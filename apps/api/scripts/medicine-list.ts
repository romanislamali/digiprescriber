// Reads the downloaded list, decides what doctors can find, and stores it.
import { createHash } from 'node:crypto';
import type { Client } from 'pg';
import { z } from 'zod';

const sourceRecord = z.object({
  id: z.string().min(1),
  concept_class: z.string(),
  dar_number: z.string(),
  trade_name: z.string(),
  generic_content_raw: z.string(),
  dosage_form: z.string(),
  company: z.string(),
});
const sourceFile = z.object({
  source: z.url(),
  credit: z.string().min(1),
  fetched_at: z.iso.datetime({ offset: true }),
  server_count: z.int().positive(),
  records: z.array(sourceRecord),
});
export type SourceRecord = z.infer<typeof sourceRecord>;

type HiddenReason = 'RAW_MATERIAL' | 'INCOMPLETE' | 'VETERINARY' | 'DUPLICATE';
interface Medicine {
  source_code: string;
  registration_number: string;
  trade_name: string;
  generic_name: string;
  strength: string;
  form: string;
  company: string;
  hidden_reason: HiddenReason | null;
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Human creams such as "Bantovet" also end in "vet", so the ending does not count for these. */
const CREAMS = ['Cream', 'Ointment'];

function hiddenReason(record: SourceRecord, medicine: Medicine): HiddenReason | null {
  const { trade_name: name, form, strength } = medicine;
  if (record.concept_class !== 'Drug' || form === 'Raw Materials') return 'RAW_MATERIAL';
  if (!name || !strength) return 'INCOMPLETE';
  const isVeterinary =
    form === 'Bolus' || /\bvet\b/i.test(name) || (/vet\b/i.test(name) && !CREAMS.includes(form));
  return isVeterinary ? 'VETERINARY' : null;
}

/** The rules are explained in docs/architecture/medicine-catalogue.md. */
export function classify(records: readonly SourceRecord[]): Medicine[] {
  const seen = new Set<string>();
  // Sorted, so the same one of several repeats stays visible in every import.
  return records
    .toSorted((a, b) => (a.id < b.id ? -1 : 1))
    .map((record) => {
      // The source puts two spaces between the generic names and their strengths.
      const [generic = '', ...strength] = record.generic_content_raw.split('  ');
      const medicine: Medicine = {
        source_code: record.id,
        registration_number: tidy(record.dar_number),
        trade_name: tidy(record.trade_name),
        generic_name: tidy(generic),
        strength: tidy(strength.join(' ')),
        form: tidy(record.dosage_form),
        company: tidy(record.company),
        hidden_reason: null,
      };
      medicine.hidden_reason = hiddenReason(record, medicine);
      if (!medicine.hidden_reason) {
        const { trade_name, generic_name, strength, form, company } = medicine;
        const key = JSON.stringify([trade_name, generic_name, strength, form, company]);
        if (seen.has(key.toLowerCase())) medicine.hidden_reason = 'DUPLICATE';
        else seen.add(key.toLowerCase());
      }
      return medicine;
    });
}

const LARGEST_LOSS = 0.1;
const INCOMING = `incoming AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x (
  source_code text, registration_number text, trade_name text, generic_name text, strength text,
  form text, company text, hidden_reason catalogue.hidden_reason))`;

export interface ImportReport {
  records: number;
  added: number;
  changed: number;
  disappeared: number;
  visible: number;
  hidden: Record<string, number>;
}

/**
 * Stores the list in one transaction and returns what changed. Without `apply`, everything is
 * checked and counted, then rolled back. `client` must be the migration login.
 */
export async function importMedicines(
  client: Client,
  file: Buffer,
  { apply }: { apply: boolean },
): Promise<ImportReport> {
  const list = sourceFile.parse(JSON.parse(file.toString('utf8')));
  const { records } = list;
  if (records.length !== list.server_count) {
    throw new Error(`The file is incomplete: ${records.length} of ${list.server_count} records`);
  }
  if (new Set(records.map(({ id }) => id)).size !== records.length) {
    throw new Error('The file contains the same record twice');
  }
  const incoming = JSON.stringify(classify(records));
  const count = async (sql: string, values: unknown[] = []) =>
    (await client.query<{ n: number }>(sql, values)).rows[0]?.n ?? 0;

  await client.query('BEGIN');
  try {
    await client.query('LOCK TABLE catalogue.imports IN EXCLUSIVE MODE'); // one import at a time
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO catalogue.imports (source_url, credit, fetched_at, file_sha256, record_count, imported_at)
       VALUES ($1, $2, $3, $4, $5, clock_timestamp()) RETURNING id`,
      [
        list.source,
        list.credit,
        list.fetched_at,
        createHash('sha256').update(file).digest(),
        records.length,
      ],
    );
    const importId = rows[0]?.id;
    const before = await count(
      `SELECT count(*)::int AS n FROM catalogue.medicines
       WHERE hidden_reason IS DISTINCT FROM 'NOT_IN_LATEST_LIST'`,
    );
    const added = await count(
      `WITH ${INCOMING} SELECT count(*)::int AS n FROM incoming i WHERE NOT EXISTS (
         SELECT FROM catalogue.medicines m WHERE m.source_code = i.source_code)`,
      [incoming],
    );
    const changed = await count(
      `WITH ${INCOMING} SELECT count(*)::int AS n FROM incoming i JOIN catalogue.medicines m USING (source_code)
       WHERE (m.registration_number, m.trade_name, m.generic_name, m.strength, m.form, m.company)
         IS DISTINCT FROM
             (i.registration_number, i.trade_name, i.generic_name, i.strength, i.form, i.company)`,
      [incoming],
    );
    await client.query(
      `WITH ${INCOMING} INSERT INTO catalogue.medicines AS m (source_code, registration_number, trade_name,
         generic_name, strength, form, company, hidden_reason, last_import_id)
       SELECT source_code, registration_number, trade_name, generic_name, strength, form, company,
         hidden_reason, $2::uuid FROM incoming
       ON CONFLICT (source_code) DO UPDATE SET
         registration_number = excluded.registration_number, trade_name = excluded.trade_name,
         generic_name = excluded.generic_name, strength = excluded.strength, form = excluded.form,
         company = excluded.company, last_import_id = excluded.last_import_id,
         hidden_reason = CASE WHEN m.hidden_reason = 'REVIEWER' THEN m.hidden_reason
                              ELSE excluded.hidden_reason END`,
      [incoming, importId],
    );
    const { rowCount } = await client.query(
      `UPDATE catalogue.medicines SET hidden_reason = 'NOT_IN_LATEST_LIST'
       WHERE last_import_id <> $1
         AND (hidden_reason IS NULL OR hidden_reason NOT IN ('REVIEWER', 'NOT_IN_LATEST_LIST'))`,
      [importId],
    );
    const disappeared = rowCount ?? 0;
    if (disappeared > before * LARGEST_LOSS) {
      throw new Error(`${disappeared} of ${before} products would disappear. Check the file.`);
    }
    const { rows: groups } = await client.query<{ reason: string | null; n: number }>(
      `SELECT hidden_reason AS reason, count(*)::int AS n FROM catalogue.medicines GROUP BY 1`,
    );
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    if (apply) await client.query('ANALYZE catalogue.medicines');
    return {
      records: records.length,
      added,
      changed,
      disappeared,
      visible: groups.find(({ reason }) => reason === null)?.n ?? 0,
      hidden: Object.fromEntries(groups.flatMap(({ reason, n }) => (reason ? [[reason, n]] : []))),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/** Hides products that a qualified reviewer rejected. Later imports keep them hidden. */
export async function hideReviewed(client: Client, sourceCodes: string[]): Promise<void> {
  await client.query('BEGIN');
  try {
    const { rowCount } = await client.query(
      `UPDATE catalogue.medicines SET hidden_reason = 'REVIEWER' WHERE source_code = ANY ($1)`,
      [sourceCodes],
    );
    if (rowCount !== new Set(sourceCodes).size) throw new Error('Some codes were not found');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/** Records who checked the current list. The next import has to be reviewed again. */
export async function markReviewed(client: Client, reviewer: string): Promise<void> {
  if (!reviewer.trim()) throw new Error('Name the qualified person who reviewed the list');
  const { rowCount } = await client.query(
    `UPDATE catalogue.imports SET reviewed_by = $1, reviewed_at = now()
     WHERE id = (SELECT id FROM catalogue.imports ORDER BY imported_at DESC LIMIT 1)`,
    [reviewer.trim()],
  );
  if (rowCount !== 1) throw new Error('There is no list to review');
}
