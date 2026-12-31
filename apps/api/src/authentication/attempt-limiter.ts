import { Injectable } from '@nestjs/common';
import { TooManyAttemptsException } from '../common/too-many-attempts.exception.js';
import { IdentityDatabase } from '../database/identity-database.js';
import type { RequestSource } from '../http/request-context.js';
import { IdentifierHasher, networkOf } from './identifier-hasher.js';
import { SecurityEventWriter } from './security-event-writer.js';

const MINUTE = 60_000;

/**
 * Checked in the order listed, stopping at the first that refuses. For sign-in, one address
 * therefore uses up only a few of an account's attempts, so by itself it cannot lock a doctor out
 * from everywhere else. Limits by network alone stay loose: mobile networks share addresses.
 */
const RULES = {
  sign_in: [
    { scope: 'sign_in.ip', by: 'network', limit: 100, windowMs: 15 * MINUTE },
    { scope: 'sign_in.account_ip', by: 'both', limit: 5, windowMs: 15 * MINUTE },
    { scope: 'sign_in.account', by: 'account', limit: 20, windowMs: 60 * MINUTE },
  ],
  // The account limit keeps us from flooding somebody's inbox.
  registration: [
    { scope: 'registration.ip', by: 'network', limit: 50, windowMs: 60 * MINUTE },
    { scope: 'registration.account', by: 'account', limit: 3, windowMs: 60 * MINUTE },
  ],
  registration_completion: [
    { scope: 'registration_completion.ip', by: 'network', limit: 100, windowMs: 15 * MINUTE },
  ],
  password_reset: [
    { scope: 'password_reset.ip', by: 'network', limit: 50, windowMs: 60 * MINUTE },
    { scope: 'password_reset.account', by: 'account', limit: 3, windowMs: 60 * MINUTE },
  ],
  password_reset_completion: [
    { scope: 'password_reset_completion.ip', by: 'network', limit: 100, windowMs: 15 * MINUTE },
  ],
} as const;

export type LimitedAction = keyof typeof RULES;

interface Counter {
  scope: string;
  keyHash: Uint8Array<ArrayBuffer>;
  windowStart: Date;
}

@Injectable()
export class AttemptLimiter {
  constructor(
    private readonly identity: IdentityDatabase,
    private readonly hasher: IdentifierHasher,
    private readonly events: SecurityEventWriter,
  ) {}

  /** Counts the attempt before any work is done, so parallel attempts cannot slip through. */
  async reserve(action: LimitedAction, email: string, source: RequestSource): Promise<Counter[]> {
    const network = networkOf(source.ip);
    const keys = { network: [network], account: [email], both: [email, network] };
    const now = Date.now();
    const counters: Counter[] = [];
    for (const { scope, by, limit, windowMs } of RULES[action]) {
      const windowStart = new Date(now - (now % windowMs));
      const expiresAt = new Date(windowStart.getTime() + windowMs);
      const counter = { scope, keyHash: this.hasher.hash(scope, ...keys[by]), windowStart };
      const { attempts } = await this.identity.client.rateLimit.upsert({
        where: { scope_keyHash_windowStart: counter },
        create: { ...counter, expiresAt },
        update: { attempts: { increment: 1 } },
      });
      if (attempts > limit) {
        // Once per window, so that a flood does not also flood the security log.
        if (attempts === limit + 1) {
          await this.events.write(this.identity.client, source, {
            type: `${action}.rate_limited`,
            outcome: 'DENIED',
            ...(email && { subjectHash: this.hasher.hash('email', email) }),
          });
        }
        throw new TooManyAttemptsException(Math.ceil((expiresAt.getTime() - now) / 1000));
      }
      counters.push(counter);
    }
    return counters;
  }

  /** For attempts that turned out to be legitimate and should not count. */
  async release(counters: Counter[]): Promise<void> {
    await this.identity.client.rateLimit.updateMany({
      where: { OR: counters },
      data: { attempts: { decrement: 1 } },
    });
  }
}
