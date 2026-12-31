import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditWriter } from '../src/database/audit-writer.js';
import type { Patient } from '../src/patients/patients.service.js';
import { type Api, startApi } from './support/api.ts';
import { connect } from './support/database.ts';

const DETAILS = { fullName: 'রহিমা সিনথেটিক', sex: 'FEMALE', birth: null, phone: null };

let api: Api;
let admin: Client; // prepares and inspects data only
let a: Doctor;
let b: Doctor;

interface Doctor {
  cookie: string;
  tenantId: string;
}
interface Body {
  patient: Patient;
  patients: Patient[];
  hasMore: boolean;
  workspace: { id: string };
}
const bodyOf = (response: { body: unknown }) => response.body as Body;

async function newDoctor(): Promise<Doctor> {
  const { cookie } = await api.signUp();
  const body = { name: 'Synthetic chamber', displayName: 'Dr. Synthetic' };
  const response = await api.post('workspaces', body, { cookie }).expect(201);
  return { cookie, tenantId: bodyOf(response).workspace.id };
}
const create = (details: object = {}, as = a) =>
  api.post('patients', { ...DETAILS, ...details }, { cookie: as.cookie });
const created = async (details: object = {}, as = a) =>
  bodyOf(await create({ confirmedNotDuplicate: true, ...details }, as).expect(201)).patient;
const search = async (query = '', as = a) =>
  bodyOf(await api.post('patients/search', { query }, { cookie: as.cookie }).expect(200)).patients;
const read = (id: string, as = a) => api.get(`patients/${id}`, as.cookie);
const update = (id: string, body: object, as = a) =>
  api.put(`patients/${id}`, { ...DETAILS, ...body }, { cookie: as.cookie });

async function audit(doctor = a) {
  const { rows } = await admin.query<{ event: string; row: string }>(
    `SELECT concat_ws(' ', action, outcome, result_count::text, nullif(changed_fields, '{}')::text) AS event,
            e::text AS row
     FROM app.audit_events e WHERE tenant_id = $1 AND resource_type = 'patient'
     ORDER BY occurred_at, id`,
    [doctor.tenantId],
  );
  return { events: rows.map((row) => row.event), text: rows.map((row) => row.row).join('\n') };
}

beforeAll(async () => {
  api = await startApi();
  admin = await connect('DATABASE_ADMIN_URL');
});
afterAll(() => Promise.all([api.app.close(), admin.end()]));
beforeEach(async () => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  [a, b] = [await newDoctor(), await newDoctor()];
});
afterEach(() => vi.restoreAllMocks());

describe('patient access', () => {
  it('needs a session and a selected workspace', async () => {
    await api.post('patients/search', {}).expect(401);
    const { cookie } = await api.signUp();
    const response = await api.post('patients/search', {}, { cookie }).expect(403);
    expect(response.body).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });

  it('gives another workspace the same answer as for a patient that does not exist', async () => {
    const { id } = await created();
    const [theirs, missing] = [await read(id, b).expect(404), await read(randomUUID(), b)];
    expect(theirs.body).toEqual(missing.body);
    await update(id, { version: 1, fullName: 'changed' }, b).expect(404);
    expect(await search('', b)).toEqual([]);
    expect(await search('সিনথেটিক', b)).toEqual([]);
    expect(bodyOf(await read(id).expect(200)).patient.fullName).toBe(DETAILS.fullName);
    expect((await audit(b)).events).toEqual([
      'patient.read DENIED',
      'patient.read DENIED',
      'patient.update DENIED',
      'patient.search ALLOWED 0',
      'patient.search ALLOWED 0',
    ]);
  });

  it('never warns about patients of another workspace', async () => {
    await created({ phone: '01700000001' }, b);
    await create({ phone: '01700000001' }).expect(201);
  });

  it('is refused to an owner who is not a doctor, and after removal', async () => {
    await admin.query(
      `UPDATE app.tenant_memberships SET roles = '{TENANT_OWNER}' WHERE tenant_id = $1`,
      [a.tenantId],
    );
    await api.post('patients/search', {}, { cookie: a.cookie }).expect(403);
    await create().expect(403);
    await admin.query(`UPDATE app.tenant_memberships SET status = 'REMOVED' WHERE tenant_id = $1`, [
      b.tenantId,
    ]);
    await api.post('patients/search', {}, { cookie: b.cookie }).expect(403);
  });
});

describe('patient records', () => {
  it('need only a name', async () => {
    const response = await create().expect(201);
    expect(bodyOf(response).patient).toEqual({
      id: bodyOf(response).patient.id,
      fullName: DETAILS.fullName,
      sex: 'FEMALE',
      dateOfBirth: null,
      dateOfBirthIsEstimated: false,
      phone: null,
      version: 1,
    });
  });

  it.each([
    ['a blank name', { fullName: '  ' }],
    ['an unknown sex', { sex: 'x' }],
    ['a word as phone number', { phone: 'none' }],
    ['a birth date in the future', { birth: { kind: 'date', date: '2999-01-01' } }],
    ['an impossible date', { birth: { kind: 'date', date: '2020-02-30' } }],
    ['a birth date too long ago', { birth: { kind: 'date', date: '1850-01-01' } }],
    ['a negative age', { birth: { kind: 'age', years: -1 } }],
    ['a tenant', { tenantId: randomUUID() }],
    ['an author', { createdByMembershipId: randomUUID() }],
  ])('refuse %s, without repeating what was sent', async (_, details) => {
    const response = await create(details).expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_INPUT' });
    expect(response.text).not.toContain(DETAILS.fullName);
    expect(await search()).toEqual([]);
  });

  it('keep an exact birth date, and mark one worked out from an age', async () => {
    const exact = await created({ birth: { kind: 'date', date: '1990-05-17' } });
    expect(exact).toMatchObject({ dateOfBirth: '1990-05-17', dateOfBirthIsEstimated: false });
    const estimated = await created({ birth: { kind: 'age', years: 40 } });
    expect(estimated.dateOfBirthIsEstimated).toBe(true);
  });

  it('do not grow younger when saved again with the same age', async () => {
    const { id } = await created({ birth: { kind: 'age', years: 40 } });
    await admin.query(
      `UPDATE app.patients SET date_of_birth = date_of_birth - interval '100 days' WHERE id = $1`,
      [id],
    );
    const before = bodyOf(await read(id)).patient.dateOfBirth;
    const same = await update(id, { version: 1, birth: { kind: 'age', years: 40 } }).expect(200);
    expect(bodyOf(same).patient.dateOfBirth).toBe(before);
    const other = await update(id, { version: 2, birth: { kind: 'age', years: 41 } }).expect(200);
    expect(bodyOf(other).patient.dateOfBirth).not.toBe(before);
  });

  it('refuse a save based on an old version, also when two arrive together', async () => {
    const { id } = await created();
    const saves = await Promise.all([
      update(id, { version: 1, fullName: 'First' }),
      update(id, { version: 1, fullName: 'Second' }),
    ]);
    expect(saves.map((response) => response.status).sort()).toEqual([200, 409]);
    const stale = await update(id, { version: 1, fullName: 'Third' }).expect(409);
    expect(stale.body).toMatchObject({ code: 'STALE_VERSION' });
    expect(bodyOf(await read(id)).patient).toMatchObject({ version: 2 });
  });

  it('are hidden once archived', async () => {
    const { id } = await created();
    await admin.query(`UPDATE app.patients SET archived_at = now() WHERE id = $1`, [id]);
    await read(id).expect(404);
    await update(id, { version: 1 }).expect(404);
    expect(await search()).toEqual([]);
    await create().expect(201); // and cause no duplicate warning
  });
});

describe('possible duplicates', () => {
  it.each([
    ['name, in another case', { fullName: 'KARIM Synthetic', phone: null }],
    ['phone, in another form', { fullName: 'Someone else', phone: '+880 1712-345678' }],
  ])('with the same %s are shown, and can be accepted', async (_, second) => {
    const first = await created({ fullName: 'Karim synthetic', phone: '01712345678' });
    const response = await create(second).expect(409);
    expect(response.body).toMatchObject({ code: 'POSSIBLE_DUPLICATE', patients: [first] });
    expect(await search()).toHaveLength(1);
    await create({ ...second, confirmedNotDuplicate: true }).expect(201);
    expect(await search()).toHaveLength(2);
  });
});

describe('patient search', () => {
  it('finds part of a name or phone number, in either script', async () => {
    const karim = await created({ fullName: 'Karim 100%_ok', phone: '01712345678' });
    const boro = await created({ fullName: 'বড় মিয়া' });
    const names = async (query: string) => (await search(query)).map(({ fullName }) => fullName);

    expect(await names('')).toEqual([boro.fullName, karim.fullName]); // newest first
    expect(await names('kARI')).toEqual([karim.fullName]);
    expect(await names('34567')).toEqual([karim.fullName]);
    expect(await names('+88 01712-345678')).toEqual([karim.fullName]);
    expect(await names('০১৭১২')).toEqual([karim.fullName]);
    expect(await names('বড়')).toEqual([boro.fullName]);
    expect(await names('0%_o')).toEqual([karim.fullName]);
    for (const wildcard of ['%', '_', '\\']) {
      expect(await names(wildcard)).toEqual(wildcard === '\\' ? [] : [karim.fullName]);
    }
    expect(await names(`' OR 1=1 --`)).toEqual([]);
  });

  it('returns pages without gaps or repeats', async () => {
    await admin.query(
      `INSERT INTO app.patients (tenant_id, full_name, created_by_membership_id)
       SELECT m.tenant_id, 'Synthetic ' || n, m.id
       FROM app.tenant_memberships m, generate_series(1, 45) n WHERE m.tenant_id = $1`,
      [a.tenantId],
    );
    const seen: string[] = [];
    const sizes: number[] = [];
    let page: Body;
    do {
      const after = seen.at(-1);
      const response = await api.post('patients/search', { after }, { cookie: a.cookie });
      page = bodyOf(response);
      seen.push(...page.patients.map(({ id }) => id));
      sizes.push(page.patients.length);
    } while (page.hasMore);
    expect(sizes).toEqual([20, 20, 5]);
    expect(new Set(seen).size).toBe(45);
  });
});

describe('patient audit trail', () => {
  it('records each action, with field names but no patient details', async () => {
    const { id } = await created({ phone: '01712345678' });
    await create({ phone: '01712345678' }).expect(409);
    await read(id).expect(200);
    await search('রহিমা');
    await update(id, { version: 1, fullName: 'Marker name', phone: '01799999999' }).expect(200);

    const { events, text } = await audit();
    expect(events).toEqual([
      'patient.create ALLOWED',
      'patient.create DENIED 1',
      'patient.read ALLOWED',
      'patient.search ALLOWED 1',
      'patient.update ALLOWED {fullName,phone}',
    ]);
    expect(text).not.toMatch(/রহিমা|Marker|01712345678|01799999999/);
  });

  it('comes first: without it nothing is shown or saved', async () => {
    const { id } = await created();
    const writer = api.app.get(AuditWriter, { strict: false });
    const failing = vi.spyOn(writer, 'write').mockRejectedValue(new Error('synthetic'));
    for (const request of [
      read(id),
      create({ fullName: 'Other' }),
      update(id, { version: 1, fullName: 'Changed' }),
    ]) {
      const response = await request.expect(500);
      expect(response.text).not.toContain(DETAILS.fullName);
    }
    failing.mockRestore();
    expect((await search()).map(({ fullName }) => fullName)).toEqual([DETAILS.fullName]);
  });
});
