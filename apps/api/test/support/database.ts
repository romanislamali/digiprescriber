import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { type Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { TEST_DATABASE } from '../test-database.ts';

type UrlName =
  | 'DATABASE_ADMIN_URL' // bypasses RLS: only to prepare or inspect data, never as the subject
  | 'DATABASE_APP_URL'
  | 'DATABASE_AUTH_URL'
  | 'DATABASE_MIGRATION_URL';

function testUrl(name: UrlName): string {
  const url = process.env[name] ?? '';
  if (!url.endsWith(`/${TEST_DATABASE}`)) throw new Error(`${name} is not the test database`);
  return url;
}

export async function connect(name: UrlName): Promise<Client> {
  const client = new Client({ connectionString: testUrl(name) });
  await client.connect();
  return client;
}

export function prisma(name: UrlName, max = 3): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl(name), max }) });
}

/** Sets the context the way the tenant gateway will: for this transaction only. */
export function inContext<T>(
  client: PrismaClient,
  context: { tenantId?: string; userId?: string },
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${context.tenantId ?? ''}, true),
                                  set_config('app.user_id', ${context.userId ?? ''}, true)`;
      return work(tx);
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
}

export interface Workspace {
  tenantId: string;
  userId: string;
  membershipId: string;
}

export function auditEvent(workspace: Workspace): Prisma.AuditEventCreateManyInput {
  return {
    tenantId: workspace.tenantId,
    actorType: 'USER',
    actorUserId: workspace.userId,
    action: 'test.action',
    outcome: 'ALLOWED',
    resourceType: 'tenant',
    requestId: randomUUID(),
  };
}

export async function createUser(auth: PrismaClient): Promise<string> {
  const user = await auth.user.create({
    data: {
      email: `synthetic-${randomBytes(8).toString('hex')}@example.test`,
      passwordCredential: { create: { passwordHash: '$argon2id$synthetic' } },
    },
  });
  return user.id;
}

export async function createWorkspace(app: PrismaClient, userId: string): Promise<Workspace> {
  const tenantId = randomUUID();
  return inContext(app, { tenantId, userId }, async (tx) => {
    await tx.tenant.create({ data: { id: tenantId, name: 'Synthetic chamber', type: 'SOLO' } });
    const membership = await tx.tenantMembership.create({
      data: { tenantId, userId, displayName: 'Synthetic', roles: ['TENANT_OWNER', 'DOCTOR'] },
    });
    const workspace = { tenantId, userId, membershipId: membership.id };
    await tx.auditEvent.createMany({ data: [auditEvent(workspace)] });
    return workspace;
  });
}

/**
 * Makes PostgreSQL refuse security events from one address while `work` runs. Test files share the
 * database and run in parallel, so changing a grant here would break the others.
 */
export async function withoutSecurityEvents(
  admin: Client,
  ip: string,
  work: () => Promise<void>,
): Promise<void> {
  const name = `test_refuse_${randomBytes(6).toString('hex')}`;
  const table = 'identity.security_events';
  const address = admin.escapeLiteral(ip);
  await admin.query(
    `ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK (ip <> ${address}) NOT VALID`,
  );
  try {
    await work();
  } finally {
    await admin.query(`ALTER TABLE ${table} DROP CONSTRAINT ${name}`);
  }
}
