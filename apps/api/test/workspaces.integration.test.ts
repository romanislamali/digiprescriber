import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditWriter } from '../src/database/audit-writer.js';
import { type Api, cookieFrom, PASSWORD, startApi } from './support/api.ts';
import { connect } from './support/database.ts';

const BODY = { name: 'সিনথেটিক চেম্বার', displayName: 'Dr. Synthetic' };

let api: Api;
let admin: Client; // prepares and inspects data only
let email: string;
let cookie: string;

const create = (as = cookie, body: object = BODY) => api.post('workspaces', body, { cookie: as });
const select = (id: string, as = cookie) => api.post('workspaces/select', { id }, { cookie: as });

interface Body {
  workspace: { id: string };
  workspaces: { id: string }[];
  activeTenantId: string | null;
}
const bodyOf = (response: { body: unknown }) => response.body as Body;
const list = async (as = cookie) => bodyOf(await api.get('workspaces', as).expect(200)).workspaces;
const active = async (as = cookie) =>
  bodyOf(await api.get('auth/session', as).expect(200)).activeTenantId;
const createdId = async (as = cookie) => bodyOf(await create(as).expect(201)).workspace.id;

beforeAll(async () => {
  api = await startApi();
  admin = await connect('DATABASE_ADMIN_URL');
});
afterAll(() => Promise.all([api.app.close(), admin.end()]));
beforeEach(async () => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  ({ email, cookie } = await api.signUp());
});
afterEach(() => vi.restoreAllMocks());

describe('workspaces', () => {
  it('need a session', async () => {
    await api.get('workspaces').expect(401);
    await create('').expect(401);
    await select(randomUUID(), '').expect(401);
  });

  it('are created with their owner, recorded, and selected', async () => {
    expect(await list()).toEqual([]);
    const id = await createdId();

    const expected = { id, ...BODY, type: 'SOLO', roles: ['TENANT_OWNER', 'DOCTOR'] };
    expect(await list()).toEqual([expected]);
    expect(await active()).toBe(id);
    const { rows } = await admin.query(
      `SELECT action, outcome, resource_id, actor_membership_id IS NOT NULL AS member
       FROM app.audit_events WHERE tenant_id = $1`,
      [id],
    );
    expect(rows).toEqual([
      { action: 'workspace.create', outcome: 'ALLOWED', resource_id: id, member: true },
    ]);
  });

  it('are limited to one per user, even for simultaneous requests', async () => {
    // Holding the same lock makes both requests overlap for certain, instead of by luck.
    const lock = `hashtextextended((SELECT id::text FROM identity.users WHERE email = $1), 0)`;
    await admin.query(`SELECT pg_advisory_lock(${lock})`, [email]);
    const pending = Promise.all([create(), create()]);
    try {
      await expect
        .poll(async () => {
          const { rows } = await admin.query<{ waiting: number }>(
            `SELECT count(*)::int AS waiting FROM pg_locks
             WHERE locktype = 'advisory' AND NOT granted
               AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
               AND (classid::bigint << 32 | objid::bigint) = ${lock}`,
            [email],
          );
          return rows[0]?.waiting;
        })
        .toBe(2);
    } finally {
      await admin.query(`SELECT pg_advisory_unlock(${lock})`, [email]);
    }
    const statuses = (await pending).map((response) => response.status);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await list()).toHaveLength(1);
  });

  it('are not created when that cannot be recorded', async () => {
    const writer = api.app.get(AuditWriter, { strict: false });
    vi.spyOn(writer, 'write').mockRejectedValueOnce(new Error('synthetic'));
    await create().expect(500);
    expect(await list()).toEqual([]);
    expect(await active()).toBeNull();
  });

  it('of other users are neither listed nor selectable, and look nonexistent', async () => {
    const id = await createdId();
    const stranger = await api.signUp();
    expect(await list(stranger.cookie)).toEqual([]);
    const theirs = await select(id, stranger.cookie).expect(404);
    const missing = await select(randomUUID(), stranger.cookie).expect(404);
    expect(theirs.body).toEqual(missing.body);
    expect(await active(stranger.cookie)).toBeNull();
  });

  it('can be selected again after signing in', async () => {
    const id = await createdId();
    const fresh = cookieFrom(await api.post('auth/sign-in', { email, password: PASSWORD }));
    expect(await active(fresh)).toBeNull();
    await select(id, fresh).expect(204);
    expect(await active(fresh)).toBe(id);
  });

  it('disappear when suspended, without allowing a new one', async () => {
    const id = await createdId();
    await admin.query(`UPDATE app.tenants SET status = 'SUSPENDED' WHERE id = $1`, [id]);
    expect(await list()).toEqual([]);
    await select(id).expect(404);
    await create().expect(409);
  });

  it.each(['SUSPENDED', 'REMOVED'])('disappear when the membership is %s', async (status) => {
    const id = await createdId();
    await admin.query(`UPDATE app.tenant_memberships SET status = $1 WHERE tenant_id = $2`, [
      status,
      id,
    ]);
    expect(await list()).toEqual([]);
    await select(id).expect(404);
  });

  it.each([
    ['a missing name', { displayName: 'x' }],
    ['a blank name', { ...BODY, name: '   ' }],
    ['a long name', { ...BODY, name: 'x'.repeat(201) }],
    ['control characters', { ...BODY, name: 'a\u0000b' }],
    ['a chosen role', { ...BODY, roles: ['TENANT_OWNER'] }],
    ['a chosen tenant', { ...BODY, id: randomUUID() }],
  ])('refuse %s', async (_, body) => {
    await create(cookie, body).expect(400);
    expect(await list()).toEqual([]);
  });
});
