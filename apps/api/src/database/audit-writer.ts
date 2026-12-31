import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Caller } from '../authorization/caller.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuditOutcome } from '../generated/prisma/enums.js';

/** Identifiers and names only. Never put patient details, clinical text or search terms here. */
export interface AuditEvent {
  /** For example "patient.read". */
  action: `${string}.${string}`;
  resourceType: string;
  resourceId?: string;
  /** Names of changed fields, never their values. */
  changedFields?: string[];
  /** Number of records returned by a list or search. */
  resultCount?: number;
}

export interface AuditActor {
  caller: Caller;
  tenantId: string;
  membershipId: string | null;
}

export class AuditUnavailableException extends ServiceUnavailableException {
  constructor() {
    super({
      statusCode: 503,
      code: 'AUDIT_UNAVAILABLE',
      message: 'The request could not be recorded, so it was not completed.',
    });
  }
}

@Injectable()
export class AuditWriter {
  private readonly logger = new Logger(AuditWriter.name);
  private failures = 0;

  /** Failures since this process started. Any increase needs an operator's attention. */
  get failureCount(): number {
    return this.failures;
  }

  /** Throws if the events cannot be stored, so that the surrounding transaction fails too. */
  async write(
    tx: Prisma.TransactionClient,
    actor: AuditActor,
    outcome: AuditOutcome,
    events: readonly AuditEvent[],
  ): Promise<void> {
    const { principal, requestId, ip } = actor.caller;
    try {
      // createMany, because create() reads the row back and digi_app may only insert.
      await tx.auditEvent.createMany({
        data: events.map((event) => ({
          tenantId: actor.tenantId,
          actorType: 'USER',
          actorUserId: principal.userId,
          actorMembershipId: actor.membershipId,
          sessionId: principal.sessionId,
          requestId,
          ip,
          outcome,
          action: event.action,
          resourceType: event.resourceType,
          resourceId: event.resourceId ?? null,
          changedFields: event.changedFields ?? [],
          resultCount: event.resultCount ?? null,
        })),
      });
    } catch (error) {
      this.reportFailure(requestId, events, error);
      throw new AuditUnavailableException();
    }
  }

  /** `audit_write_failure` is the name to alert on. Error messages may contain data; omit them. */
  reportFailure(requestId: string, events: readonly AuditEvent[], error: unknown): void {
    this.failures += 1;
    this.logger.error({
      event: 'audit_write_failure',
      failureCount: this.failures,
      requestId,
      actions: events.map((event) => event.action),
      errorType: error instanceof Error ? error.name : 'UnknownError',
    });
  }
}
