import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Principal } from '../authorization/caller.js';
import { AuditUnavailableException } from '../common/audit-unavailable.exception.js';
import { IdentityDatabase } from '../database/identity-database.js';
import type { RequestSource } from '../http/request-context.js';
import { IdentifierHasher } from './identifier-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { SecurityEventWriter } from './security-event-writer.js';
import { SessionService } from './session.service.js';
import { SignInLimiter, TooManyAttemptsException } from './sign-in-limiter.js';

export interface SignInAttempt {
  email: string;
  password: string;
  userAgent: string | null;
  /** The session cookie the browser already had, if any. It is ended, never reused. */
  previousToken: string | null;
}

export interface SignedInUser {
  id: string;
  email: string;
}

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly identity: IdentityDatabase,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordHasher,
    private readonly limiter: SignInLimiter,
    private readonly events: SecurityEventWriter,
    private readonly hasher: IdentifierHasher,
  ) {}

  async signIn(
    attempt: SignInAttempt,
    source: RequestSource,
  ): Promise<{ token: string; user: SignedInUser }> {
    const { email } = attempt;
    const subjectHash = this.hasher.hash('email', email);
    const counters = await this.limiter.reserve(email, source.ip).catch(async (error: unknown) => {
      if (error instanceof TooManyAttemptsException && error.firstRefusal) {
        await this.events.write(this.identity.client, source, {
          type: 'sign_in.rate_limited',
          outcome: 'DENIED',
          subjectHash,
        });
      }
      throw error;
    });

    const user = await this.identity.client.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        passwordCredential: { select: { passwordHash: true } },
      },
    });
    const passwordHash = user?.passwordCredential?.passwordHash ?? null;
    const correct = await this.passwords.verify(attempt.password, passwordHash);

    if (!user || !correct || user.status !== 'ACTIVE') {
      await this.events.write(this.identity.client, source, {
        type: 'sign_in',
        outcome: correct ? 'DENIED' : 'FAILED',
        subjectHash,
        ...(user && { userId: user.id }),
      });
      // The same answer for an unknown account, a wrong password and a disabled account.
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'SIGN_IN_FAILED',
        message: 'The email or password is not correct.',
      });
    }
    if (!user.emailVerifiedAt) {
      await this.events.write(this.identity.client, source, {
        type: 'sign_in',
        outcome: 'DENIED',
        subjectHash,
        userId: user.id,
      });
      // Safe to reveal: only someone who knows the password gets here.
      throw new ForbiddenException({
        statusCode: 403,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Confirm your email address before signing in.',
      });
    }

    const previous = attempt.previousToken
      ? await this.sessions.resolve(attempt.previousToken)
      : null;
    const token = await this.identity.transaction(async (tx) => {
      if (previous) await this.sessions.revoke(tx, previous.sessionId, 'SIGNED_OUT');
      const session = await this.sessions.create(tx, {
        userId: user.id,
        ip: source.ip,
        userAgent: attempt.userAgent,
      });
      await this.events.write(tx, source, {
        type: 'sign_in',
        outcome: 'SUCCEEDED',
        subjectHash,
        userId: user.id,
        sessionId: session.id,
      });
      return session.token;
    });
    await this.limiter.release(counters);
    return { token, user: { id: user.id, email: user.email } };
  }

  /** Ends the session even if the event cannot be recorded: leaving it usable would be worse. */
  async signOut(token: string, source: RequestSource): Promise<void> {
    const principal = await this.sessions.resolve(token);
    if (!principal) return;
    const { userId, sessionId } = principal;
    await this.sessions.revoke(this.identity.client, sessionId, 'SIGNED_OUT');
    try {
      await this.events.write(this.identity.client, source, {
        type: 'sign_out',
        outcome: 'SUCCEEDED',
        userId,
        sessionId,
      });
    } catch (error) {
      // Already logged for alerting.
      if (!(error instanceof AuditUnavailableException)) throw error;
    }
  }

  async currentUser(principal: Principal): Promise<SignedInUser> {
    return this.identity.client.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { id: true, email: true },
    });
  }
}
