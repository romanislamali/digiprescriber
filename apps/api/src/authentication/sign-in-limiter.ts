import { HttpException, Injectable } from '@nestjs/common';
import { IdentityDatabase } from '../database/identity-database.js';
import { IdentifierHasher, networkOf } from './identifier-hasher.js';

const MINUTE = 60_000;

/**
 * Checked in this order, stopping at the first that refuses. One address therefore uses up only a
 * few of an account's attempts, so it cannot lock a doctor out from everywhere else by itself.
 */
const RULES = [
  { scope: 'sign_in.ip', limit: 100, windowMs: 15 * MINUTE },
  { scope: 'sign_in.account_ip', limit: 5, windowMs: 15 * MINUTE },
  { scope: 'sign_in.account', limit: 20, windowMs: 60 * MINUTE },
] as const;

export class TooManyAttemptsException extends HttpException {
  constructor(
    readonly retryAfterSeconds: number,
    /** True once per window, so that a flood does not also flood the security log. */
    readonly firstRefusal: boolean,
  ) {
    super(
      {
        statusCode: 429,
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Too many attempts. Try again later.',
        retryAfterSeconds,
      },
      429,
    );
  }
}

type Counter = { scope: string; keyHash: Uint8Array<ArrayBuffer>; windowStart: Date };

@Injectable()
export class SignInLimiter {
  constructor(
    private readonly identity: IdentityDatabase,
    private readonly hasher: IdentifierHasher,
  ) {}

  /** Counts the attempt before the password is checked, so parallel guesses cannot slip through. */
  async reserve(email: string, ip: string | null): Promise<Counter[]> {
    const network = networkOf(ip);
    const parts = {
      'sign_in.ip': [network],
      'sign_in.account_ip': [email, network],
      'sign_in.account': [email],
    };
    const now = Date.now();
    const counters: Counter[] = [];
    for (const { scope, limit, windowMs } of RULES) {
      const windowStart = new Date(now - (now % windowMs));
      const expiresAt = new Date(windowStart.getTime() + windowMs);
      const counter = { scope, keyHash: this.hasher.hash(scope, ...parts[scope]), windowStart };
      const { attempts } = await this.identity.client.rateLimit.upsert({
        where: { scope_keyHash_windowStart: counter },
        create: { ...counter, expiresAt },
        update: { attempts: { increment: 1 } },
      });
      if (attempts > limit) {
        const seconds = Math.ceil((expiresAt.getTime() - now) / 1000);
        throw new TooManyAttemptsException(seconds, attempts === limit + 1);
      }
      counters.push(counter);
    }
    return counters;
  }

  /** A correct password does not count against the limits. */
  async release(counters: Counter[]): Promise<void> {
    await this.identity.client.rateLimit.updateMany({
      where: { OR: counters },
      data: { attempts: { decrement: 1 } },
    });
  }
}
