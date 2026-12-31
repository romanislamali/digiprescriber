// pnpm medicines:fetch
// Downloads the registered medicines of Bangladesh, one page at a time. Takes about 12 minutes. The
// result stays outside version control: permission to redistribute it has not been confirmed.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { z } from 'zod';

const SERVER = 'https://tr.ocl.dghs.gov.bd';
const LIST = '/orgs/MoHFW/collections/dgda-registered-drugs-valueset/';
const CREDIT =
  'Drug registration data: Directorate General of Drug Administration (DGDA), Government of Bangladesh. Curated and mapped to ICD-11 by DGHS.';
const ATTEMPTS = 4;

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? '');
const page = z.array(
  z.object({
    id: z.string(),
    concept_class: z.string(),
    extras: z.object({
      dar_number: text,
      trade_name: text,
      generic_content_raw: text,
      dosage_form: text,
      company: text,
    }),
  }),
);

async function load(number: number) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(
        `${SERVER}/api${LIST}concepts/?limit=1000&verbose=true&page=${number}`,
        { signal: AbortSignal.timeout(60_000) },
      );
      if (!response.ok) throw new Error(`The server answered ${response.status}`);
      return {
        pages: Number(response.headers.get('pages')),
        total: Number(response.headers.get('num_found')),
        records: page.parse(await response.json()),
      };
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await pause(attempt * 5_000);
    }
  }
}

const records: object[] = [];
let pages = 1;
let total = 0;
for (let number = 1; number <= pages; number++) {
  const result = await load(number);
  ({ pages, total } = result);
  if (!(pages > 0 && total > 0)) throw new Error('The server did not say how many records exist');
  records.push(...result.records.map(({ extras, ...record }) => ({ ...record, ...extras })));
  process.stdout.write(`${number} of ${pages}\n`);
  await pause(500);
}

const folder = resolve(import.meta.dirname, '../../../data/medicines');
const file = resolve(folder, 'dgda-registered-drugs.json');
mkdirSync(folder, { recursive: true });
writeFileSync(
  `${file}.part`,
  JSON.stringify({
    source: `${SERVER}${LIST}`,
    credit: CREDIT,
    fetched_at: new Date().toISOString(),
    server_count: total,
    records,
  }),
);
renameSync(`${file}.part`, file); // never leaves half a file behind
process.stdout.write(`${records.length} records saved. Next: pnpm medicines:import\n`);
