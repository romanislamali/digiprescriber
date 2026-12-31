import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { TenantRole, TenantType } from '../generated/prisma/enums.js';
import { AuditWriter } from './audit-writer.js';
import { AppPrismaClient } from './prisma-clients.js';
import { setTenantContext, TRANSACTION_OPTIONS } from './tenant-context.js';

export interface Workspace {
  id: string;
  name: string;
  type: TenantType;
  /** The caller's own name and roles in it. */
  displayName: string;
  roles: TenantRole[];
}

/** What a user can do before a workspace is selected. Everything else goes through TenantDatabase. */
@Injectable()
export class WorkspaceDirectory {
  constructor(
    private readonly client: AppPrismaClient,
    private readonly auditWriter: AuditWriter,
  ) {}

  /** Workspaces the caller can use now: active, with an active membership. */
  async list(caller: Caller): Promise<Workspace[]> {
    const { userId } = caller.principal;
    return this.client.$transaction(async (tx) => {
      await setTenantContext(tx, null, userId);
      const memberships = await tx.tenantMembership.findMany({
        where: { userId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
        select: {
          displayName: true,
          roles: true,
          tenant: { select: { id: true, name: true, type: true } },
        },
        orderBy: { createdAt: 'asc' },
      });
      return memberships.map(({ tenant, ...membership }) => ({ ...tenant, ...membership }));
    }, TRANSACTION_OPTIONS);
  }

  /** A solo practice whose creator is both owner and doctor. One per user in the MVP. */
  async createSolo(
    caller: Caller,
    { name, displayName }: { name: string; displayName: string },
  ): Promise<Workspace> {
    const { userId } = caller.principal;
    return this.client.$transaction(async (tx) => {
      await setTenantContext(tx, null, userId);
      await this.refuseSecondWorkspace(tx, userId);

      const tenantId = randomUUID();
      await setTenantContext(tx, tenantId, userId);
      const tenant = await tx.tenant.create({
        data: { id: tenantId, name, type: 'SOLO' },
        select: { id: true, name: true, type: true },
      });
      const membership = await tx.tenantMembership.create({
        data: { tenantId, userId, displayName, roles: ['TENANT_OWNER', 'DOCTOR'] },
        select: { id: true, displayName: true, roles: true },
      });
      await this.auditWriter.write(
        tx,
        { caller, tenantId, membershipId: membership.id },
        'ALLOWED',
        [{ action: 'workspace.create', resourceType: 'tenant', resourceId: tenantId }],
      );
      return { ...tenant, displayName: membership.displayName, roles: membership.roles };
    }, TRANSACTION_OPTIONS);
  }

  /**
   * Suspended workspaces count too, so a suspension cannot be escaped by starting again. The lock
   * makes simultaneous requests of one user wait for each other.
   */
  private async refuseSecondWorkspace(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
    const existing = await tx.tenantMembership.count({
      where: { userId, status: { not: 'REMOVED' } },
    });
    if (existing > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'WORKSPACE_EXISTS',
        message: 'You already have a workspace.',
      });
    }
  }
}
