import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Logger, NotFoundException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Client } from 'pg';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import { AppModule } from '../src/app.module.js';
import type { Caller } from '../src/authorization/caller.js';
import { AuditWriter } from '../src/database/audit-writer.js';
import { AppPrismaClient } from '../src/database/prisma-clients.js';
import {
  AuditedRefusal,
  TenantDatabase,
  type TenantTransaction,
} from '../src/database/tenant-database.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  connect,
  createUser,
  createWorkspace,
  prisma,
  type Workspace,
} from './support/database.ts';

const READ = { action: 'tenant.read', resourceType: 'tenant' } as const;

let module: TestingModule;
let gateway: TenantDatabase;
let writer: AuditWriter;
let admin: Client; // prepares and inspects data only
let app: PrismaClient;
let auth: PrismaClient;
let a: Workspace;
let b: Workspace;
let errorLog: MockInstance;

beforeAll(async () => {
  module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  gateway = module.get(TenantDatabase, { strict: false });
  writer = module.get(AuditWriter, { strict: false });
  admin = await connect('DATABASE_ADMIN_URL');
  app = prisma('DATABASE_APP_URL');
  auth = prisma('DATABASE_AUTH_URL');
});
afterAll(() => Promise.all([module.close(), admin.end(), app.$disconnect(), auth.$disconnect()]));

beforeEach(async () => {
  errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  a = await createWorkspace(app, await createUser(auth));
  b = await createWorkspace(app, await createUser(auth));
});
afterEach(() => vi.restoreAllMocks());

function caller(workspace: Workspace, overrides: Partial<Caller> = {}): Caller {
  return {
    principal: {
      userId: workspace.userId,
      sessionId: randomUUID(),
      activeTenantId: workspace.tenantId,
    },
    requestId: randomUUID(),
    ip: '192.0.2.10',
    ...overrides,
  };
}

const eventsOf = async (request: Caller) =>
  (
    await admin.query<Record<string, unknown>>(
      'SELECT * FROM app.audit_events WHERE request_id = $1',
      [request.requestId],
    )
  ).rows;

const nameOf = async (workspace: Workspace) =>
  (
    await admin.query<{ name: string }>('SELECT name FROM app.tenants WHERE id = $1', [
      workspace.tenantId,
    ])
  ).rows[0]?.name;

const rename = (request: Caller, name: string) =>
  gateway.run(request, 'tenant.manage', async (tx, context) => {
    await tx.tenant.update({ where: { id: context.tenantId }, data: { name } });
    context.audit({
      action: 'tenant.update',
      resourceType: 'tenant',
      resourceId: context.tenantId,
      changedFields: ['name'],
    });
    return 'renamed';
  });

describe('allowed operations', () => {
  it('saves the change together with a complete audit event', async () => {
    const request = caller(a);
    await expect(rename(request, 'New name')).resolves.toBe('renamed');

    expect(await nameOf(a)).toBe('New name');
    expect(await eventsOf(request)).toEqual([
      expect.objectContaining({
        tenant_id: a.tenantId,
        actor_type: 'USER',
        actor_user_id: a.userId,
        actor_membership_id: a.membershipId,
        session_id: request.principal.sessionId,
        ip: '192.0.2.10',
        action: 'tenant.update',
        outcome: 'ALLOWED',
        resource_id: a.tenantId,
        changed_fields: ['name'],
      }),
    ]);
  });

  it('sees only the active workspace, even without a filter', async () => {
    const ids = await gateway.run(caller(a), 'member.manage', async (tx, context) => {
      const rows = await tx.tenantMembership.findMany();
      context.audit({ ...READ, resultCount: rows.length });
      return rows.map((row) => row.id);
    });
    expect(ids).toEqual([a.membershipId]);
  });

  it('leaves no workspace selected on its pooled connections, even after failures', async () => {
    const pool = module.get(AppPrismaClient, { strict: false });
    await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) =>
        gateway.run(caller(i % 2 ? a : b), 'tenant.manage', (_tx, context) => {
          if (i % 3 === 0) throw new Error('rollback');
          context.audit(READ);
          return Promise.resolve();
        }),
      ),
    );
    // More simultaneous reads than connections, so every connection is reused.
    const visible = await Promise.all(Array.from({ length: 40 }, () => pool.tenant.count()));
    expect(visible.every((count) => count === 0)).toBe(true);
  });

  it('keeps many simultaneous callers apart', async () => {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => {
        const workspace = i % 2 ? a : b;
        return gateway.run(caller(workspace), 'tenant.manage', async (tx, context) => {
          context.audit(READ);
          const rows = await tx.tenant.findMany();
          return rows.length === 1 && rows[0]?.id === workspace.tenantId;
        });
      }),
    );
    expect(results.every(Boolean)).toBe(true);
  });
});

it('offers features no direct audit access and no raw SQL', () => {
  // Checked by the compiler: these lines fail type-checking if the members become available.
  const misuse = (tx: TenantTransaction): unknown[] => [
    // @ts-expect-error audit events are recorded through the context
    tx.auditEvent,
    // @ts-expect-error raw SQL could change the tenant
    tx.$queryRaw,
  ];
  expect(misuse).toBeTypeOf('function');
});

describe('refused operations', () => {
  const expectRefusal = async (request: Caller, permission: 'patient.read' | 'tenant.manage') => {
    const work = vi.fn();
    await expect(gateway.run(request, permission, work)).rejects.toMatchObject({
      status: 403,
      response: { code: 'ACCESS_DENIED' },
    });
    expect(work).not.toHaveBeenCalled();
    expect(await eventsOf(request)).toEqual([
      expect.objectContaining({
        action: permission,
        outcome: 'DENIED',
        actor_user_id: request.principal.userId,
      }),
    ]);
  };

  it('refuses a user who is not a member of the workspace', async () => {
    const request = caller(a);
    request.principal.activeTenantId = b.tenantId;
    await expectRefusal(request, 'tenant.manage');
  });

  it.each(['SUSPENDED', 'REMOVED'])('refuses a %s member from the next request', async (status) => {
    await rename(caller(a), 'Before');
    await admin.query('UPDATE app.tenant_memberships SET status = $1 WHERE id = $2', [
      status,
      a.membershipId,
    ]);
    await expectRefusal(caller(a), 'tenant.manage');
  });

  it('refuses everyone in a suspended workspace', async () => {
    await admin.query(`UPDATE app.tenants SET status = 'SUSPENDED' WHERE id = $1`, [a.tenantId]);
    await expectRefusal(caller(a), 'tenant.manage');
  });

  it('refuses clinical access to an owner who is not a doctor', async () => {
    await admin.query(`UPDATE app.tenant_memberships SET roles = '{TENANT_OWNER}' WHERE id = $1`, [
      a.membershipId,
    ]);
    await expectRefusal(caller(a), 'patient.read');
  });

  it('refuses when no workspace is selected', async () => {
    const request = caller(a);
    request.principal.activeTenantId = null;
    const work = vi.fn();
    await expect(gateway.run(request, 'tenant.manage', work)).rejects.toMatchObject({
      response: { code: 'NO_ACTIVE_WORKSPACE' },
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('records a failed lookup, rolls back, and returns the given error', async () => {
    const request = caller(a);
    const attempt = gateway.run(request, 'tenant.manage', async (tx, context) => {
      await tx.tenant.update({ where: { id: context.tenantId }, data: { name: 'Partial' } });
      const other = await tx.tenantMembership.findUnique({ where: { id: b.membershipId } });
      if (!other) {
        throw new AuditedRefusal(new NotFoundException(), {
          action: 'member.read',
          resourceType: 'tenant_membership',
          resourceId: b.membershipId,
        });
      }
      return other;
    });

    await expect(attempt).rejects.toMatchObject({ status: 404 });
    expect(await nameOf(a)).toBe('Synthetic chamber');
    expect(await eventsOf(request)).toEqual([
      expect.objectContaining({ action: 'member.read', outcome: 'DENIED', tenant_id: a.tenantId }),
    ]);
  });
});

describe('fails closed', () => {
  // PostgreSQL rejects this as an IP address, so only the audit write fails.
  const unauditable = (workspace: Workspace) => caller(workspace, { ip: 'not-an-address' });

  it('saves nothing, answers 503 and raises an alert when the audit write fails', async () => {
    const before = writer.failureCount;
    const request = unauditable(a);
    await expect(rename(request, 'Unaudited')).rejects.toMatchObject({
      status: 503,
      response: { code: 'AUDIT_UNAVAILABLE' },
    });

    expect(await nameOf(a)).toBe('Synthetic chamber');
    expect(writer.failureCount).toBe(before + 1);
    expect(errorLog).toHaveBeenCalledWith({
      event: 'audit_write_failure',
      failureCount: before + 1,
      requestId: request.requestId,
      actions: ['tenant.update'],
      errorType: expect.any(String) as string,
    });
  });

  it('returns no data from a read that cannot be recorded', async () => {
    await expect(
      gateway.run(unauditable(a), 'tenant.manage', (tx, context) => {
        context.audit(READ);
        return tx.tenant.findMany();
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('still refuses, and raises an alert, when a refusal cannot be recorded', async () => {
    const before = writer.failureCount;
    const request = unauditable(a);
    request.principal.activeTenantId = b.tenantId;
    await expect(gateway.run(request, 'tenant.manage', vi.fn())).rejects.toMatchObject({
      status: 403,
    });
    expect(writer.failureCount).toBe(before + 1);
  });

  it('rolls back an operation that forgot to record an audit event', async () => {
    await expect(
      gateway.run(caller(a), 'tenant.manage', (tx, context) =>
        tx.tenant.update({ where: { id: context.tenantId }, data: { name: 'Forgotten' } }),
      ),
    ).rejects.toThrow(/recorded no audit event/);
    expect(await nameOf(a)).toBe('Synthetic chamber');
  });

  it('never reports success after a swallowed database error', async () => {
    await expect(
      gateway.run(caller(a), 'member.manage', async (tx, context) => {
        await tx.tenant.update({ where: { id: context.tenantId }, data: { name: 'Lost' } });
        await tx.tenantMembership
          .create({
            data: {
              tenantId: context.tenantId,
              userId: context.userId, // already a member
              displayName: 'x',
              roles: ['DOCTOR'],
            },
          })
          .catch(() => undefined);
        context.audit(READ);
        return 'looks fine';
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(await nameOf(a)).toBe('Synthetic chamber');
  });
});
