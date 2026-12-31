import { Injectable, Logger } from '@nestjs/common';
import { AuditUnavailableException } from '../common/audit-unavailable.exception.js';
import type { IdentityClient } from '../database/identity-database.js';
import type { SecurityEventOutcome } from '../generated/prisma/enums.js';
import type { RequestSource } from '../http/request-context.js';

export interface SecurityEvent {
  type:
    | 'sign_in'
    | 'sign_out'
    | 'registration.requested'
    | 'registration.completed'
    | 'password_reset.requested'
    | 'password_reset.completed'
    | `${string}.rate_limited`;
  outcome: SecurityEventOutcome;
  userId?: string;
  sessionId?: string;
  /** Keyed hash of the attempted email address. Never the address itself. */
  subjectHash?: Uint8Array<ArrayBuffer>;
}

@Injectable()
export class SecurityEventWriter {
  private readonly logger = new Logger(SecurityEventWriter.name);

  /** Throws if the event cannot be stored, so an unrecorded sign-in does not succeed. */
  async write(client: IdentityClient, source: RequestSource, event: SecurityEvent): Promise<void> {
    try {
      // createMany, because create() reads the row back and digi_auth may only insert.
      await client.securityEvent.createMany({ data: [{ ...event, ...source }] });
    } catch (error) {
      // `audit_write_failure` is the name to alert on. Error messages may contain data; omit them.
      this.logger.error({
        event: 'audit_write_failure',
        requestId: source.requestId,
        actions: [event.type],
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new AuditUnavailableException();
    }
  }
}
