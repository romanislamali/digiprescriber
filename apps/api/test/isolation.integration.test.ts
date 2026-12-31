import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import {
  auditEvent,
  connect,
  createUser,
  createWorkspace,
  inContext,
  prisma,
  type Workspace,
} from './support/database.ts';

const RLS = /row-level security/;
const DENIED = /permission denied/;

let app: PrismaClient;
let auth: PrismaClient;
let a: Workspace;
let b: Workspace;

beforeAll(async () => {
  app = prisma('DATABASE_APP_URL');
  auth = prisma('DATABASE_AUTH_URL');
  const [userA, userB] = await Promise.all([createUser(auth), createUser(auth)]);
  a = await createWorkspace(app, userA);
  b = await createWorkspace(app, userB);
});

afterAll(() => Promise.all([app.$disconnect(), auth.$disconnect()]));

const inA = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => inContext(app, a, work);

it('runs as restricted roles, so these tests cannot pass by bypassing RLS', async () => {
  for (const [client, role] of [
    [app, 'digi_app'],
    [auth, 'digi_auth'],
  ] as const) {
    const rows = await client.$queryRaw`
      SELECT session_user::text AS "session", current_user::text AS "current", rolsuper, rolbypassrls
      FROM pg_roles WHERE rolname = current_user`;
    expect(rows).toEqual([{ session: role, current: role, rolsuper: false, rolbypassrls: false }]);
  }
});

describe('tenant isolation', () => {
  it('has a scenario here for every tenant table', async () => {
    const db = await connect('DATABASE_MIGRATION_URL');
    const { rows } = await db.query<{ relname: string }>(
      `SELECT relname FROM pg_class WHERE relnamespace = 'app'::regnamespace AND relkind IN ('r', 'p')
       ORDER BY relname`,
    );
    await db.end();
    expect(rows.map((row) => row.relname)).toEqual([
      'audit_events',
      'consultations',
      'patients',
      'prescriptions',
      'tenant_memberships',
      'tenants',
    ]);
  });

  it('shows nothing without a context', async () => {
    expect(await app.tenant.count()).toBe(0);
    expect(await app.tenantMembership.count()).toBe(0);
  });

  it('rejects writes without a context', async () => {
    await expect(
      app.tenant.create({ data: { id: randomUUID(), name: 'x', type: 'SOLO' } }),
    ).rejects.toThrow(RLS);
    await expect(
      app.tenantMembership.create({
        data: { tenantId: a.tenantId, userId: b.userId, displayName: 'x', roles: ['DOCTOR'] },
      }),
    ).rejects.toThrow(RLS);
    await expect(app.auditEvent.createMany({ data: [auditEvent(a)] })).rejects.toThrow(RLS);
  });

  it('hides the other tenant, even when asked by ID', async () => {
    await inA(async (tx) => {
      expect((await tx.tenant.findMany()).map((t) => t.id)).toEqual([a.tenantId]);
      expect(await tx.tenant.findUnique({ where: { id: b.tenantId } })).toBeNull();
      expect((await tx.tenantMembership.findMany()).map((m) => m.id)).toEqual([a.membershipId]);
      expect(await tx.tenantMembership.findUnique({ where: { id: b.membershipId } })).toBeNull();
    });
  });

  it('changes nothing in the other tenant', async () => {
    await inA(async (tx) => {
      const tenants = await tx.tenant.updateMany({
        where: { id: b.tenantId },
        data: { name: 'changed' },
      });
      const members = await tx.tenantMembership.updateMany({
        where: { id: b.membershipId },
        data: { status: 'REMOVED' },
      });
      expect([tenants.count, members.count]).toEqual([0, 0]);
    });
  });

  it('rejects rows created for the other tenant', async () => {
    await expect(
      inA((tx) =>
        tx.tenantMembership.create({
          data: { tenantId: b.tenantId, userId: a.userId, displayName: 'x', roles: ['DOCTOR'] },
        }),
      ),
    ).rejects.toThrow(RLS);
    await expect(inA((tx) => tx.auditEvent.createMany({ data: [auditEvent(b)] }))).rejects.toThrow(
      RLS,
    );
  });

  it('never allows a row to change tenant', async () => {
    await expect(
      inA((tx) => tx.tenantMembership.updateMany({ data: { tenantId: b.tenantId } })),
    ).rejects.toThrow(DENIED);
  });

  it('lists only the user’s own active workspaces when no tenant is selected', async () => {
    const list = () =>
      inContext(app, { userId: a.userId }, async (tx) => ({
        tenants: (await tx.tenant.findMany()).map((t) => t.id),
        memberships: (await tx.tenantMembership.findMany()).map((m) => m.id),
      }));
    expect(await list()).toEqual({ tenants: [a.tenantId], memberships: [a.membershipId] });

    const second = await createWorkspace(app, a.userId);
    await inContext(app, second, (tx) =>
      tx.tenantMembership.updateMany({ data: { status: 'REMOVED' } }),
    );
    expect((await list()).tenants).toEqual([a.tenantId]);
  });

  it('keeps context apart on a small shared pool, including after rollbacks', async () => {
    const small = prisma('DATABASE_APP_URL', 2);
    let wrongRows = 0;
    let rowsWithoutContext = 0;
    await Promise.all(
      Array.from({ length: 300 }, async (_, i) => {
        if (i % 3 === 2) {
          rowsWithoutContext += await small.tenant.count();
          return;
        }
        const workspace = i % 2 ? a : b;
        const rollback = new Error('rollback');
        await inContext(small, workspace, async (tx) => {
          const rows = await tx.tenantMembership.findMany();
          if (rows.length !== 1 || rows[0]?.tenantId !== workspace.tenantId) wrongRows++;
          if (i % 5 === 0) throw rollback;
        }).catch((error: unknown) => {
          if (error !== rollback) throw error;
        });
      }),
    );
    await small.$disconnect();
    expect({ wrongRows, rowsWithoutContext }).toEqual({ wrongRows: 0, rowsWithoutContext: 0 });
  });
});

describe('patients', () => {
  const patient = (workspace: Workspace, createdBy = workspace) => ({
    tenantId: workspace.tenantId,
    fullName: 'Synthetic patient',
    createdByMembershipId: createdBy.membershipId,
  });
  const inB = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => inContext(app, b, work);

  it('are visible and changeable only in their own tenant', async () => {
    const { id } = await inB((tx) => tx.patient.create({ data: patient(b) }));

    expect(await app.patient.count()).toBe(0); // no context
    await inA(async (tx) => {
      expect(await tx.patient.findUnique({ where: { id } })).toBeNull();
      expect(await tx.patient.count({ where: { tenantId: b.tenantId } })).toBe(0);
      const { count } = await tx.patient.updateMany({ where: { id }, data: { fullName: 'x' } });
      expect(count).toBe(0);
    });
    const unchanged = await inB((tx) => tx.patient.findUniqueOrThrow({ where: { id } }));
    expect(unchanged.fullName).toBe('Synthetic patient');
  });

  it('cannot be created without a context, for another tenant, or by another tenant’s member', async () => {
    await expect(app.patient.create({ data: patient(a) })).rejects.toThrow(RLS);
    await expect(inA((tx) => tx.patient.create({ data: patient(b) }))).rejects.toThrow(RLS);
    await expect(inA((tx) => tx.patient.create({ data: patient(a, b) }))).rejects.toThrow(
      /patients_created_by_fkey|[Ff]oreign key/,
    );
  });

  it('cannot change tenant or author, and cannot be deleted', async () => {
    await inA((tx) => tx.patient.create({ data: patient(a) }));
    for (const data of [
      { tenantId: b.tenantId },
      { createdByMembershipId: b.membershipId },
      { createdAt: new Date(0) },
    ]) {
      await expect(inA((tx) => tx.patient.updateMany({ data }))).rejects.toThrow(DENIED);
    }
    await expect(inA((tx) => tx.patient.deleteMany())).rejects.toThrow(DENIED);
  });

  it('cannot be reached by digi_auth', async () => {
    await expect(auth.patient.findMany()).rejects.toThrow(DENIED);
  });
});

describe('role separation', () => {
  it('keeps digi_app away from identity data', async () => {
    await expect(app.user.findMany()).rejects.toThrow(DENIED);
    await expect(app.passwordCredential.findMany()).rejects.toThrow(DENIED);
    await expect(app.session.findMany()).rejects.toThrow(DENIED);
    await expect(app.userToken.findMany()).rejects.toThrow(DENIED);
  });

  it('keeps digi_auth away from tenant data', async () => {
    await expect(auth.tenant.findMany()).rejects.toThrow(DENIED);
    await expect(auth.tenantMembership.findMany()).rejects.toThrow(DENIED);
  });

  it.each([
    'SET ROLE digi_owner',
    'TRUNCATE app.tenants CASCADE',
    'DELETE FROM app.tenant_memberships',
    'DROP POLICY tenant_isolation ON app.tenants',
    'ALTER TABLE app.tenants DISABLE ROW LEVEL SECURITY',
    `UPDATE app.tenants SET status = 'ACTIVE'`,
    'SELECT * FROM public._prisma_migrations',
  ])('refuses digi_app: %s', async (sql) => {
    const db = await connect('DATABASE_APP_URL');
    try {
      await expect(db.query(sql)).rejects.toThrow(/permission denied|must be owner/);
    } finally {
      await db.end();
    }
  });
});

describe('audit events', () => {
  it('can be added but not read or changed', async () => {
    await inA((tx) => tx.auditEvent.createMany({ data: [auditEvent(a)] }));
    await expect(inA((tx) => tx.auditEvent.findMany())).rejects.toThrow(DENIED);
    await expect(inA((tx) => tx.auditEvent.updateMany({ data: { action: 'x' } }))).rejects.toThrow(
      DENIED,
    );
    await expect(inA((tx) => tx.auditEvent.deleteMany())).rejects.toThrow(DENIED);
  });

  it('cannot be backdated or signed as platform staff', async () => {
    await expect(
      inA((tx) =>
        tx.auditEvent.createMany({ data: [{ ...auditEvent(a), occurredAt: new Date(0) }] }),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      inA((tx) =>
        tx.auditEvent.createMany({ data: [{ ...auditEvent(a), actorType: 'PLATFORM_STAFF' }] }),
      ),
    ).rejects.toThrow(RLS);
  });

  it('undo the change they describe when they cannot be written', async () => {
    await expect(
      inA(async (tx) => {
        await tx.tenant.update({ where: { id: a.tenantId }, data: { name: 'unaudited' } });
        await tx.auditEvent.createMany({ data: [{ ...auditEvent(a), occurredAt: new Date() }] });
      }),
    ).rejects.toThrow(DENIED);
    const tenant = await inA((tx) => tx.tenant.findUniqueOrThrow({ where: { id: a.tenantId } }));
    expect(tenant.name).toBe('Synthetic chamber');
  });
});

describe('sessions', () => {
  const HOUR = 3_600_000;
  const session = (lifetime: number, kind: 'FULL' | 'MFA_PENDING' = 'FULL') => {
    const now = Date.now();
    return {
      userId: a.userId,
      tokenHash: randomBytes(32),
      kind,
      startedAt: new Date(now),
      authenticatedAt: new Date(now),
      expiresAt: new Date(now + lifetime),
    };
  };

  it('can be created and revoked, but not extended', async () => {
    const { id } = await auth.session.create({ data: session(12 * HOUR) });
    await auth.session.update({
      where: { id },
      data: { revokedAt: new Date(), revokedReason: 'SIGNED_OUT' },
    });
    await expect(
      auth.session.update({ where: { id }, data: { expiresAt: new Date() } }),
    ).rejects.toThrow(DENIED);
  });

  it('cannot exceed 12 hours, or 10 minutes while MFA is pending', async () => {
    await expect(auth.session.create({ data: session(12 * HOUR + 1000) })).rejects.toThrow(
      /sessions_absolute_limit/,
    );
    await expect(auth.session.create({ data: session(HOUR, 'MFA_PENDING') })).rejects.toThrow(
      /sessions_pending_limit/,
    );
  });

  it('store only a 32-byte hash, and emails only in normalized form', async () => {
    await expect(
      auth.session.create({ data: { ...session(HOUR), tokenHash: randomBytes(16) } }),
    ).rejects.toThrow(/check constraint/);
    await expect(auth.user.create({ data: { email: 'Mixed@Example.test' } })).rejects.toThrow(
      /users_email_normalized/,
    );
  });
});

describe('consultations and prescription drafts', () => {
  const inB = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => inContext(app, b, work);
  const patientOf = async (workspace: Workspace) => {
    const row = await inContext(app, workspace, (tx) =>
      tx.patient.create({
        data: {
          tenantId: workspace.tenantId,
          fullName: 'Synthetic patient',
          createdByMembershipId: workspace.membershipId,
        },
      }),
    );
    return row.id;
  };
  const visit = (workspace: Workspace, patientId: string, doctor = workspace) => ({
    tenantId: workspace.tenantId,
    patientId,
    doctorMembershipId: doctor.membershipId,
  });
  let patientA: string;
  let patientB: string;
  let theirs: { consultationId: string; id: string };

  beforeAll(async () => {
    [patientA, patientB] = [await patientOf(a), await patientOf(b)];
    theirs = await inB(async (tx) => {
      const { id: consultationId } = await tx.consultation.create({ data: visit(b, patientB) });
      return tx.prescription.create({ data: { tenantId: b.tenantId, consultationId } });
    });
  });

  it('are visible and changeable only in their own tenant', async () => {
    expect([await app.consultation.count(), await app.prescription.count()]).toEqual([0, 0]);
    await inA(async (tx) => {
      const { id, consultationId } = theirs;
      expect(await tx.consultation.findUnique({ where: { id: consultationId } })).toBeNull();
      expect(await tx.prescription.findUnique({ where: { id } })).toBeNull();
      const { count } = await tx.prescription.updateMany({ where: { id }, data: { advice: 'x' } });
      expect(count).toBe(0);
    });
  });

  it('cannot refer to another tenant’s patient, doctor or visit', async () => {
    const foreignKey = /[Ff]oreign key/;
    const start = (data: ReturnType<typeof visit>) => inA((tx) => tx.consultation.create({ data }));
    await expect(start(visit(b, patientB))).rejects.toThrow(RLS);
    await expect(start(visit(a, patientB))).rejects.toThrow(foreignKey);
    await expect(start(visit(a, patientA, b))).rejects.toThrow(foreignKey);
    await expect(
      inA((tx) =>
        tx.prescription.create({
          data: { tenantId: a.tenantId, consultationId: theirs.consultationId },
        }),
      ),
    ).rejects.toThrow(foreignKey);
  });

  it('cannot move to another patient, doctor, visit or time, and cannot be deleted', async () => {
    for (const data of [
      { patientId: patientB },
      { doctorMembershipId: b.membershipId },
      { startedAt: new Date(0) },
    ]) {
      await expect(inB((tx) => tx.consultation.updateMany({ data }))).rejects.toThrow(DENIED);
    }
    await expect(
      inB((tx) =>
        tx.consultation.create({ data: { ...visit(b, patientB), startedAt: new Date(0) } }),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      inB((tx) => tx.prescription.updateMany({ data: { consultationId: theirs.consultationId } })),
    ).rejects.toThrow(DENIED);
    await expect(inB((tx) => tx.prescription.deleteMany())).rejects.toThrow(DENIED);
    await expect(inB((tx) => tx.consultation.deleteMany())).rejects.toThrow(DENIED);
  });
});
