import type { Prisma } from '../generated/prisma/client.js';

// Shorter than digi_app's 10-second limit for an idle transaction.
export const TRANSACTION_OPTIONS = { maxWait: 3_000, timeout: 8_000 };

/**
 * Sets who and which workspace Row-Level Security sees. `true` limits both settings to this
 * transaction, so they cannot leak through the connection pool. With no workspace, a user can read
 * only their own memberships and those workspaces' names.
 */
export async function setTenantContext(
  tx: Prisma.TransactionClient,
  tenantId: string | null,
  userId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId ?? ''}, true),
                              set_config('app.user_id', ${userId}, true)`;
}
