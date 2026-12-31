import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { IdentityDatabase } from '../database/identity-database.js';
import { EmailSender } from '../email/email-sender.js';
import type { RequestSource } from '../http/request-context.js';
import { noAccountEmail, passwordChangedEmail, passwordResetEmail } from './account-emails.js';
import { AttemptLimiter } from './attempt-limiter.js';
import {
  consumeLink,
  findLinkOwner,
  InvalidLinkException,
  issueLinkToken,
  LINK_MINUTES,
} from './email-links.js';
import { IdentifierHasher } from './identifier-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { assertStrongPassword } from './password-policy.js';
import { SecurityEventWriter } from './security-event-writer.js';

@Injectable()
export class PasswordResetService {
  private readonly webOrigin: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly identity: IdentityDatabase,
    private readonly passwords: PasswordHasher,
    private readonly limiter: AttemptLimiter,
    private readonly events: SecurityEventWriter,
    private readonly hasher: IdentifierHasher,
    private readonly email: EmailSender,
  ) {
    this.webOrigin = config.get('WEB_ORIGIN', { infer: true });
  }

  /** Always sends one email, so neither the answer nor its timing shows whether the account exists. */
  async request(email: string, source: RequestSource): Promise<void> {
    await this.limiter.reserve('password_reset', email, source);

    const token = await this.identity.transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { email, status: 'ACTIVE', emailVerifiedAt: { not: null } },
        select: { id: true, email: true },
      });
      await this.events.write(tx, source, {
        type: 'password_reset.requested',
        outcome: user ? 'SUCCEEDED' : 'DENIED',
        subjectHash: this.hasher.hash('email', email),
        ...(user && { userId: user.id }),
      });
      return user && issueLinkToken(tx, user, 'PASSWORD_RESET');
    });

    await this.email.send(
      token
        ? passwordResetEmail(email, `${this.webOrigin}/reset-password#token=${token}`, LINK_MINUTES)
        : noAccountEmail(email, `${this.webOrigin}/register`),
    );
  }

  /**
   * Ends every session of the user and starts none: whoever holds the link must still sign in, so
   * a second factor cannot be skipped this way.
   */
  async complete(
    { token, password }: { token: string; password: string },
    source: RequestSource,
  ): Promise<void> {
    await this.limiter.reserve('password_reset_completion', '', source);

    const owner = await findLinkOwner(this.identity.client, token, 'PASSWORD_RESET');
    if (!owner) return this.refuse(source);
    const { userId, email } = owner;
    assertStrongPassword(password, email);
    const passwordHash = await this.passwords.hash(password); // slow, so outside the transaction

    const changed = await this.identity.transaction(async (tx) => {
      if (!(await consumeLink(tx, token, 'PASSWORD_RESET', userId))) return false;
      const now = new Date();
      const { count } = await tx.passwordCredential.updateMany({
        where: { userId, user: { email, status: 'ACTIVE' } },
        data: { passwordHash, changedAt: now },
      });
      if (count !== 1) return false;
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'PASSWORD_RESET' },
      });
      await this.events.write(tx, source, {
        type: 'password_reset.completed',
        outcome: 'SUCCEEDED',
        userId,
      });
      return true;
    });
    if (!changed) return this.refuse(source);

    // The password is already changed, so a failed notice must not look like a failed reset. The
    // sender has logged it.
    await this.email
      .send(passwordChangedEmail(email, `${this.webOrigin}/forgot-password`))
      .catch(() => undefined);
  }

  private async refuse(source: RequestSource): Promise<never> {
    await this.events.write(this.identity.client, source, {
      type: 'password_reset.completed',
      outcome: 'FAILED',
    });
    throw new InvalidLinkException();
  }
}
