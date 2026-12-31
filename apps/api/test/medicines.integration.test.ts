import 'reflect-metadata';
import type { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  hideReviewed,
  importMedicines,
  markReviewed,
  type SourceRecord,
} from '../scripts/medicine-list.ts';
import type { CatalogueEntry, CatalogueList } from '../src/database/catalogue-database.js';
import { type Api, startApi } from './support/api.ts';
import { connect } from './support/database.ts';

const record = (
  id: string,
  trade_name: string,
  generic_content_raw = 'Examplol  500 mg',
  change: Partial<SourceRecord> = {},
): SourceRecord => ({
  id,
  trade_name,
  generic_content_raw,
  concept_class: 'Drug',
  dar_number: '000-0000-000',
  dosage_form: 'Tablet',
  company: 'Synthetic Ltd.',
  ...change,
});
// Made-up products.
const RECORDS = [
  record('01', 'ZEBACHE 500', 'Otherol  500 mg'),
  record('02', 'Zeba'),
  record('03', 'Zeba', 'Examplol  120 mg/5 ml', { dosage_form: 'Syrup' }),
  record('04', 'Zeba Extend', 'Examplol  665 mg'),
  record('05', 'Plain', 'Examplol + Samplic Acid  875 mg + 125 mg'),
  record('06', 'Zeba', undefined, { dar_number: '000-0000-001' }), // repeats 02
  record('07', 'Zebavet'),
  record('08', 'Zeba Vet Powder'),
  record('09', 'Zebabol', undefined, { dosage_form: 'Bolus' }),
  record('10', 'Zebavet', undefined, { dosage_form: 'Cream' }), // a human cream
  record('11', 'Zeba raw', undefined, { concept_class: 'Ingredient' }),
  record('12', ''),
];
const file = (records = RECORDS, server_count = records.length) =>
  Buffer.from(
    JSON.stringify({
      source: 'https://example.test/list/',
      credit: 'Synthetic list',
      fetched_at: '2026-12-31T00:00:00Z',
      server_count,
      records,
    }),
  );

let api: Api;
let owner: Client;
let cookie: string;

beforeAll(async () => {
  [api, owner] = [await startApi(), await connect('DATABASE_MIGRATION_URL')];
  ({ cookie } = await api.signUp());
});
afterAll(() => Promise.all([api.app.close(), owner.end()]));
beforeEach(async () => {
  await owner.query('TRUNCATE catalogue.imports, catalogue.medicines');
  await importMedicines(owner, file(), { apply: true });
});

interface Body {
  medicines: CatalogueEntry[];
  hasMore: boolean;
  list: CatalogueList | null;
}
const search = async (query: string) =>
  (await api.post('medicines/search', { query }, { cookie }).expect(200)).body as Body;
const names = async (query: string) =>
  (await search(query)).medicines.map(({ name, strength, form }) => `${name}|${strength}|${form}`);
const hidden = async () =>
  (
    await owner.query<{ line: string }>(
      `SELECT source_code || ' ' || hidden_reason AS line FROM catalogue.medicines
       WHERE hidden_reason IS NOT NULL ORDER BY 1`,
    )
  ).rows.map(({ line }) => line);

describe('search', () => {
  it('lists the exact name above a different medicine that starts the same', async () => {
    expect(await names('zeba')).toEqual([
      'Zeba|120 mg/5 ml|Syrup',
      'Zeba|500 mg|Tablet',
      'Zeba Extend|665 mg|Tablet',
      'ZEBACHE 500|500 mg|Tablet',
      'Zebavet|500 mg|Cream',
    ]);
  });

  it('narrows by strength, form and generic, with Bangla digits too', async () => {
    expect(await names('zeba syr')).toEqual(['Zeba|120 mg/5 ml|Syrup']);
    expect((await names('Zeba ৬৬৫')).slice(0, 1)).toEqual(['Zeba Extend|665 mg|Tablet']);
    expect((await names('zeba extend'))[0]).toBe('Zeba Extend|665 mg|Tablet');
    expect(await names('samplic')).toEqual(['Plain|875 mg + 125 mg|Tablet']);
  });

  it('offers nothing for a misspelt name, wildcards or too little text', async () => {
    for (const query of ['zebba', 'eba', '%', 'z%a', '_eba', 'z', '', 'জেবা', "'; --"]) {
      expect(await names(query), query).toEqual([]);
    }
  });

  it('shows at most 20 and says that there are more', async () => {
    const many = Array.from({ length: 25 }, (_, i) => record(`m${i}`, `Many ${i}`));
    await importMedicines(owner, file([...RECORDS, ...many]), { apply: true });
    const { medicines, hasMore } = await search('many');
    expect([medicines.length, hasMore]).toEqual([20, true]);
    expect((await search('zeba')).hasMore).toBe(false);
  });

  it('needs a session and works before the first import', async () => {
    await api.post('medicines/search', { query: 'zeba' }).expect(401);
    await owner.query('TRUNCATE catalogue.imports, catalogue.medicines');
    expect(await search('zeba')).toEqual({ medicines: [], hasMore: false, list: null });
  });
});

describe('import', () => {
  it('hides what doctors should not find, with the reason', async () => {
    expect(await hidden()).toEqual([
      '06 DUPLICATE',
      '07 VETERINARY',
      '08 VETERINARY',
      '09 VETERINARY',
      '11 RAW_MATERIAL',
      '12 INCOMPLETE',
    ]);
  });

  it('only counts without --apply', async () => {
    const report = await importMedicines(owner, file([...RECORDS, record('13', 'New')]), {
      apply: false,
    });
    expect(report).toMatchObject({ records: 13, added: 1, changed: 0, disappeared: 0, visible: 7 });
    expect(await names('new')).toEqual([]);
  });

  it('updates in place, keeps IDs, and hides and restores products that come and go', async () => {
    const [before] = (await search('plain')).medicines;
    const changed = RECORDS.with(4, record('05', 'Plain', 'Examplol  1 gm'));
    const without04 = changed.filter(({ id }) => id !== '04');
    const report = await importMedicines(owner, file(without04), { apply: true });
    expect(report).toMatchObject({ added: 0, changed: 1, disappeared: 1 });
    const [after] = (await search('plain')).medicines;
    expect(after).toEqual({ ...before, genericName: 'Examplol', strength: '1 gm' });
    expect(await names('extend')).toEqual([]);
    expect(await hidden()).toContain('04 NOT_IN_LATEST_LIST');
    await importMedicines(owner, file(), { apply: true });
    expect(await names('extend')).toHaveLength(1);
  });

  it('changes nothing for an incomplete, repeated or suspiciously short file', async () => {
    const attempt = (content: Buffer) => importMedicines(owner, content, { apply: true });
    await expect(attempt(file(RECORDS, 13))).rejects.toThrow(/incomplete/);
    await expect(attempt(file([...RECORDS, record('01', 'Again')]))).rejects.toThrow(/twice/);
    await expect(attempt(file(RECORDS.slice(0, 9)))).rejects.toThrow(/would disappear/);
    expect(await names('zeba')).toHaveLength(5);
    const { rowCount } = await owner.query('SELECT FROM catalogue.imports');
    expect(rowCount).toBe(1);
  });
});

describe('review', () => {
  it('belongs to one import, and rejected products stay hidden', async () => {
    expect((await search('zeba')).list).toMatchObject({
      credit: 'Synthetic list',
      reviewed: false,
    });
    await hideReviewed(owner, ['04']);
    await markReviewed(owner, 'Synthetic pharmacist');
    expect((await search('zeba')).list?.reviewed).toBe(true);
    await importMedicines(owner, file(), { apply: true });
    expect((await search('zeba')).list?.reviewed).toBe(false);
    expect(await names('extend')).toEqual([]);
  });

  it('refuses unknown codes and an unnamed reviewer', async () => {
    await expect(hideReviewed(owner, ['02', 'nope'])).rejects.toThrow(/not found/);
    expect(await hidden()).not.toContain('02 REVIEWER');
    await expect(markReviewed(owner, ' ')).rejects.toThrow(/Name/);
  });
});

describe('database access', () => {
  it('is read-only for the API login and closed to the identity login', async () => {
    const [app, auth] = [await connect('DATABASE_APP_URL'), await connect('DATABASE_AUTH_URL')];
    try {
      for (const sql of [
        `UPDATE catalogue.medicines SET strength = 'x'`,
        'DELETE FROM catalogue.medicines',
        'TRUNCATE catalogue.medicines',
        `UPDATE catalogue.imports SET reviewed_by = 'x', reviewed_at = now()`,
      ]) {
        await expect(app.query(sql)).rejects.toThrow(/permission denied/);
      }
      await expect(auth.query('SELECT FROM catalogue.medicines')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await Promise.all([app.end(), auth.end()]);
    }
  });
});
