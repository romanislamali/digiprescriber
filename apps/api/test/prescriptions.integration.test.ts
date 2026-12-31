import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditWriter } from '../src/database/audit-writer.js';
import type { Draft, DraftListEntry } from '../src/prescriptions/prescriptions.service.js';
import { type Api, startApi } from './support/api.ts';
import { connect } from './support/database.ts';

const medicine = (name: string, frequency = '') => ({
  name,
  genericName: '',
  form: '',
  catalogueId: null,
  strength: '',
  dosage: '',
  route: '',
  frequency,
  duration: '',
  quantity: '',
  instructions: '',
  notes: '',
});
const EMPTY = {
  chiefComplaints: '',
  history: '',
  examination: '',
  diagnosis: '',
  investigations: '',
  medicines: [],
  advice: '',
  followUp: '',
};
const SECRET = 'গোপন সিনথেটিক';

let api: Api;
let admin: Client; // prepares and inspects data only
let a: Doctor;
let b: Doctor;

interface Doctor {
  cookie: string;
  tenantId: string;
  patientId: string;
}
interface Body {
  workspace: { id: string };
  patient: { id: string };
  prescriptionId: string;
  prescription: Draft;
  prescriptions: DraftListEntry[];
  version: number;
}
const bodyOf = (response: { body: unknown }) => response.body as Body;

async function newDoctor(): Promise<Doctor> {
  const { cookie } = await api.signUp();
  const chamber = { name: 'Synthetic chamber', displayName: 'Dr. Synthetic' };
  const workspace = bodyOf(await api.post('workspaces', chamber, { cookie }).expect(201)).workspace;
  const details = { fullName: SECRET, sex: 'FEMALE', birth: null, phone: null };
  const { patient } = bodyOf(await api.post('patients', details, { cookie }).expect(201));
  return { cookie, tenantId: workspace.id, patientId: patient.id };
}
const start = (patientId: string, as = a) =>
  api.post('consultations', { patientId }, { cookie: as.cookie });
const started = async (as = a) => bodyOf(await start(as.patientId, as).expect(201)).prescriptionId;
const read = (id: string, as = a) => api.get(`prescriptions/${id}`, as.cookie);
const contentOf = async (id: string) => bodyOf(await read(id).expect(200)).prescription.content;
const list = (patientId: string, as = a) =>
  api.get(`patients/${patientId}/prescriptions`, as.cookie);
const save = (id: string, version: number, change: object = {}, as = a) =>
  api.put(`prescriptions/${id}`, { ...EMPTY, ...change, version }, { cookie: as.cookie });
const discard = (id: string, version: number, as = a) =>
  api.post(`prescriptions/${id}/discard`, { version }, { cookie: as.cookie });

async function audit(doctor = a) {
  const { rows } = await admin.query<{ event: string; row: string }>(
    `SELECT concat_ws(' ', action, outcome, result_count::text, nullif(changed_fields, '{}')::text) AS event,
            e::text AS row
     FROM app.audit_events e WHERE tenant_id = $1 AND action ~ '^(prescription|consultation)\\.'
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
  [a, b] = [await newDoctor(), await newDoctor()]; // one at a time: they share an inbox
});
afterEach(() => vi.restoreAllMocks());

describe('writing a draft', () => {
  it('starts empty, saves everything as written, and is found again', async () => {
    const id = await started();
    const empty = bodyOf(await read(id).expect(200)).prescription;
    expect(empty).toMatchObject({ id, version: 1, content: EMPTY });
    expect(empty.patient).toMatchObject({ id: a.patientId, fullName: SECRET });

    const content = {
      ...EMPTY,
      chiefComplaints: '  জ্বর\n৩ দিন ',
      medicines: [medicine('কাল্পনিক ওষুধ ক', '১+০+১'), medicine(''), medicine('খ')],
      followUp: '৭ দিন পর',
    };
    expect(bodyOf(await save(id, 1, content).expect(200))).toEqual({ version: 2 });
    expect(await contentOf(id)).toEqual(content);

    await save(id, 2, { diagnosis: 'কাল্পনিক' }).expect(200);
    const newer = await started();
    const drafts = bodyOf(await list(a.patientId).expect(200)).prescriptions;
    expect(drafts.map((draft) => [draft.id, draft.diagnosis])).toEqual([
      [newer, ''],
      [id, 'কাল্পনিক'],
    ]);
  });

  it('accepts a full draft in Bangla, which is larger than 100 kB', async () => {
    const id = await started();
    const long = 'ক'.repeat(4000);
    const content = {
      ...EMPTY,
      ...Object.fromEntries(
        Object.keys(EMPTY)
          .filter((key) => key !== 'medicines')
          .map((key) => [key, long]),
      ),
      medicines: Array.from({ length: 50 }, () => medicine('খ'.repeat(200), 'গ'.repeat(200))),
    };
    expect(Buffer.byteLength(JSON.stringify(content))).toBeGreaterThan(130_000);
    await save(id, 1, content).expect(200);
    expect(await contentOf(id)).toEqual(content);
  });

  it('refuses invalid content without repeating it', async () => {
    const id = await started();
    const response = await save(id, 1, { advice: SECRET.repeat(400) }).expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_INPUT', fields: ['advice'] });
    expect(response.text).not.toContain(SECRET);
    await save(id, 1, { status: 'FINALIZED' }).expect(400);
    await save(id, 1, { patientId: b.patientId }).expect(400);
  });

  it('refuses a stale save and keeps the newer text', async () => {
    const id = await started();
    await save(id, 1, { advice: 'first' }).expect(200);
    const response = await save(id, 1, { advice: 'second' }).expect(409);
    expect(response.body).toMatchObject({ code: 'STALE_VERSION' });
    expect((await contentOf(id)).advice).toBe('first');
  });

  it('lets only one of several simultaneous saves win', async () => {
    const id = await started();
    const results = await Promise.all(
      ['x', 'y', 'z'].map((advice) => save(id, 1, { advice }).then(({ status }) => status)),
    );
    expect(results.sort()).toEqual([200, 409, 409]);
  });

  it('accepts a repeated save whose first answer was lost', async () => {
    const id = await started();
    await save(id, 1, { advice: 'same' }).expect(200);
    expect(bodyOf(await save(id, 1, { advice: 'same' }).expect(200)).version).toBe(2);
    await save(id, 2, { advice: 'next' }).expect(200);
    await save(id, 1, { advice: 'next' }).expect(409); // two versions behind
  });
});

describe('discarding', () => {
  it('hides the draft but keeps the record', async () => {
    const id = await started();
    await save(id, 1, { advice: 'kept' }).expect(200);
    await discard(id, 1).expect(409);
    await discard(id, 2).expect(204);
    await read(id).expect(404);
    await save(id, 3, { advice: 'changed' }).expect(404);
    await discard(id, 3).expect(404);
    expect(bodyOf(await list(a.patientId).expect(200)).prescriptions).toEqual([]);
    const { rows } = await admin.query('SELECT advice FROM app.prescriptions WHERE id = $1', [id]);
    expect(rows).toEqual([{ advice: 'kept' }]);
  });
});

describe('access', () => {
  it('needs a session and a selected workspace', async () => {
    await api.post('consultations', { patientId: a.patientId }).expect(401);
    const { cookie } = await api.signUp();
    await api.post('consultations', { patientId: a.patientId }, { cookie }).expect(403);
  });

  it('gives another workspace the same answer as for a draft that does not exist', async () => {
    const id = await started();
    const [theirs, missing] = [await read(id, b).expect(404), await read(randomUUID(), b)];
    expect(theirs.body).toEqual(missing.body);
    await save(id, 1, { advice: 'x' }, b).expect(404);
    await discard(id, 1, b).expect(404);
    await start(a.patientId, b).expect(404);
    await list(a.patientId, b).expect(404);
    expect(await contentOf(id)).toEqual(EMPTY);
    expect((await audit(b)).events).toEqual([
      'prescription.read DENIED',
      'prescription.read DENIED',
      'prescription.update DENIED',
      'prescription.discard DENIED',
      'consultation.start DENIED',
      'prescription.list DENIED',
    ]);
  });

  it('is limited to the responsible doctor within a workspace', async () => {
    const id = await started();
    // No screen adds a colleague yet, so the second doctor is moved in directly.
    await admin.query(
      `INSERT INTO app.tenant_memberships (tenant_id, user_id, display_name, roles)
       SELECT $1, user_id, 'Dr. Colleague', '{DOCTOR}' FROM app.tenant_memberships WHERE tenant_id = $2`,
      [a.tenantId, b.tenantId],
    );
    await api.post('workspaces/select', { id: a.tenantId }, { cookie: b.cookie });
    const colleague = { ...b, tenantId: a.tenantId };
    await api.get(`patients/${a.patientId}`, b.cookie).expect(200); // same workspace, shared patients
    await read(id, colleague).expect(404);
    await save(id, 1, { advice: 'x' }, colleague).expect(404);
    await discard(id, 1, colleague).expect(404);
    expect(bodyOf(await list(a.patientId, colleague).expect(200)).prescriptions).toEqual([]);
    await read(id).expect(200);
  });

  it('is refused to an owner who is not a doctor', async () => {
    const id = await started();
    await admin.query(
      `UPDATE app.tenant_memberships SET roles = '{TENANT_OWNER}' WHERE tenant_id = $1`,
      [a.tenantId],
    );
    await start(a.patientId).expect(403);
    await list(a.patientId).expect(403);
    await read(id).expect(403);
    await save(id, 1).expect(403);
    await discard(id, 1).expect(403);
  });

  it('starts no visit for an archived patient, but keeps existing drafts', async () => {
    const id = await started();
    await admin.query('UPDATE app.patients SET archived_at = now() WHERE id = $1', [a.patientId]);
    await start(a.patientId).expect(404);
    await read(id).expect(200);
  });
});

describe('audit', () => {
  it('records every step with section names and no clinical text', async () => {
    const id = await started();
    await save(id, 1, { diagnosis: SECRET, medicines: [medicine(SECRET)] }).expect(200);
    await read(id).expect(200);
    await list(a.patientId).expect(200);
    await save(id, 1, { advice: 'stale' }).expect(409);
    await discard(id, 2).expect(204);
    const { events, text } = await audit();
    expect(events).toEqual([
      'consultation.start ALLOWED',
      'prescription.create ALLOWED',
      'prescription.update ALLOWED {diagnosis,medicines}',
      'prescription.read ALLOWED',
      'prescription.list ALLOWED 1',
      'prescription.update DENIED',
      'prescription.discard ALLOWED',
    ]);
    expect(text).not.toContain(SECRET);
  });

  it('saves and shows nothing when the event cannot be stored', async () => {
    const id = await started();
    const write = vi
      .spyOn(AuditWriter.prototype, 'write')
      .mockRejectedValue(new Error('synthetic audit failure'));
    expect((await save(id, 1, { advice: 'x' })).status).toBeGreaterThanOrEqual(500);
    expect((await read(id)).status).toBeGreaterThanOrEqual(500);
    expect((await start(a.patientId)).status).toBeGreaterThanOrEqual(500);
    write.mockRestore();
    expect(await contentOf(id)).toEqual(EMPTY);
    expect(bodyOf(await list(a.patientId).expect(200)).prescriptions).toHaveLength(1);
  });
});
