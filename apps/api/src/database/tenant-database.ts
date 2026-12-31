import { ForbiddenException, type HttpException, Injectable } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import { hasPermission, type Permission } from '../authorization/permissions.js';
import { AuditUnavailableException } from '../common/audit-unavailable.exception.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AuditWriter, type AuditEvent } from './audit-writer.js';
import { AppPrismaClient } from './prisma-clients.js';

/**
 * The tables a feature may use. Audit events are left out, so they can only be recorded through
 * the context, and so is raw SQL, which could change the tenant. Add tables as features need them.
 */
export type TenantTransaction = Pick<Prisma.TransactionClient, 'tenant' | 'tenantMembership'>;

export interface TenantContext {
  tenantId: string;
  userId: string;
  membershipId: string;
  /** Every operation must record at least one event, or it is rolled back. */
  audit(event: AuditEvent): void;
}

/**
 * Throw this inside `run` to refuse a request, for example when a record does not exist. The
 * operation is rolled back, the refusal is still recorded, and the caller receives `exception`.
 */
export class AuditedRefusal extends Error {
  override readonly name = 'AuditedRefusal';

  constructor(
    readonly exception: HttpException,
    readonly event: AuditEvent,
  ) {
    super('Request refused');
  }
}

// Shorter than digi_app's 10-second limit for an idle transaction.
const TRANSACTION_OPTIONS = { maxWait: 3_000, timeout: 8_000 };

/**
 * The only way to reach tenant data. See docs/decisions/0003.
 *
 * Keep slow work such as password hashing, PDF rendering and network calls outside `run`: each
 * call holds a database connection until it finishes. Do not call `run` inside `run`.
 */
@Injectable()
export class TenantDatabase {
  constructor(
    private readonly client: AppPrismaClient,
    private readonly auditWriter: AuditWriter,
  ) {}

  /**
   * Runs `work` in one transaction, limited to the caller's active workspace, after checking that
   * their membership is active and grants `permission`. Nothing is returned or saved unless the
   * audit events are stored too.
   */
  async run<T>(
    caller: Caller,
    permission: Permission,
    work: (tx: TenantTransaction, context: TenantContext) => Promise<T>,
  ): Promise<T> {
    const { userId, activeTenantId: tenantId } = caller.principal;
    if (!tenantId) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'NO_ACTIVE_WORKSPACE',
        message: 'Select a workspace first.',
      });
    }

    try {
      return await this.inTenant(tenantId, userId, async (tx) => {
        const membershipId = await this.authorize(tx, tenantId, userId, permission);

        const events: AuditEvent[] = [];
        const result = await work(tx, {
          tenantId,
          userId,
          membershipId,
          audit: (event) => events.push(event),
        });
        if (events.length === 0) {
          throw new Error(`Operation under "${permission}" recorded no audit event`);
        }
        // Last on purpose. If `work` swallowed a database error, PostgreSQL would turn the commit
        // into a silent rollback; this statement fails instead, so success is never reported.
        await this.auditWriter.write(tx, { caller, tenantId, membershipId }, 'ALLOWED', events);
        return result;
      });
    } catch (error) {
      if (!(error instanceof AuditedRefusal)) throw error;
      await this.recordRefusal(caller, tenantId, error.event);
      throw error.exception;
    }
  }

  private async authorize(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    permission: Permission,
  ): Promise<string> {
    const membership = await tx.tenantMembership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      select: { id: true, roles: true, status: true, tenant: { select: { status: true } } },
    });

    if (
      membership?.status !== 'ACTIVE' ||
      membership.tenant.status !== 'ACTIVE' ||
      !hasPermission(membership.roles, permission)
    ) {
      // One answer for every reason, so it does not reveal which check failed.
      throw new AuditedRefusal(
        new ForbiddenException({
          statusCode: 403,
          code: 'ACCESS_DENIED',
          message: 'You do not have access to this.',
        }),
        { action: permission, resourceType: 'tenant', resourceId: tenantId },
      );
    }
    return membership.id;
  }

  /** Uses its own transaction, because the refused one was rolled back. */
  private async recordRefusal(caller: Caller, tenantId: string, event: AuditEvent): Promise<void> {
    try {
      await this.inTenant(tenantId, caller.principal.userId, (tx) =>
        this.auditWriter.write(tx, { caller, tenantId, membershipId: null }, 'DENIED', [event]),
      );
    } catch (error) {
      // The request stays refused either way. The writer has already reported its own failures.
      if (!(error instanceof AuditUnavailableException)) {
        this.auditWriter.reportFailure(caller.requestId, [event], error);
      }
    }
  }

  private inTenant<T>(
    tenantId: string,
    userId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(async (tx) => {
      // `true` limits both settings to this transaction, so they cannot leak through the pool.
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true),
                                  set_config('app.user_id', ${userId}, true)`;
      return work(tx);
    }, TRANSACTION_OPTIONS);
  }
}
