import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { IdentityDatabase } from '../database/identity-database.js';
import { EmailSender } from '../email/email-sender.js';
import type { RequestSource } from '../http/request-context.js';
import { confirmationEmail, existingAccountEmail } from './account-emails.js';
import { AttemptLimiter } from './attempt-limiter.js';
import type { SignedInUser } from './authentication.service.js';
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
import { type Browser, SessionService } from './session.service.js';

/**
 * Email first, password second. The password is chosen only by someone holding the emailed link,
 * so nobody can prepare an account, with a password they know, for another person's address.
 */
@Injectable()
export class RegistrationService {
  private readonly webOrigin: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly identity: IdentityDatabase,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordHasher,
    private readonly limiter: AttemptLimiter,
    private readonly events: SecurityEventWriter,
    private readonly hasher: IdentifierHasher,
    private readonly email: EmailSender,
  ) {
    this.webOrigin = config.get('WEB_ORIGIN', { infer: true });
  }

  /** Behaves the same whether or not the account exists; only the inbox owner learns which. */
  async request(email: string, source: RequestSource): Promise<void> {
    await this.limiter.reserve('registration', email, source);

    const token = await this.identity.transaction(async (tx) => {
      await tx.user.createMany({ data: [{ email }], skipDuplicates: true });
      const user = await tx.user.findUniqueOrThrow({
        where: { email },
        select: { id: true, email: true, emailVerifiedAt: true },
      });
      await this.events.write(tx, source, {
        type: 'registration.requested',
        outcome: 'SUCCEEDED',
        userId: user.id,
        subjectHash: this.hasher.hash('email', email),
      });
      return user.emailVerifiedAt ? null : issueLinkToken(tx, user, 'EMAIL_VERIFICATION');
    });

    // The token is in the fragment, which browsers never send to a server or as a referrer.
    await this.email.send(
      token
        ? confirmationEmail(
            email,
            `${this.webOrigin}/complete-registration#token=${token}`,
            LINK_MINUTES,
          )
        : existingAccountEmail(email, `${this.webOrigin}/sign-in`),
    );
  }

  async complete(
    { token, password }: { token: string; password: string },
    browser: Browser,
    source: RequestSource,
  ): Promise<{ token: string; user: SignedInUser }> {
    await this.limiter.reserve('registration_completion', '', source);

    const pending = await findLinkOwner(this.identity.client, token, 'EMAIL_VERIFICATION');
    if (!pending) return this.refuse(source);
    const { userId, email } = pending;
    assertStrongPassword(password, email);
    const passwordHash = await this.passwords.hash(password); // slow, so outside the transaction

    const sessionToken = await this.identity.transaction(async (tx) => {
      if (!(await consumeLink(tx, token, 'EMAIL_VERIFICATION', userId))) return null;
      // Two requests may hold different valid links. Only one can move the account to verified.
      const { count } = await tx.user.updateMany({
        where: { id: userId, email, status: 'ACTIVE', emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      if (count !== 1) return null;
      await tx.passwordCredential.create({
        select: { userId: true },
        data: { userId, passwordHash },
      });
      const session = await this.sessions.start(tx, userId, browser, source);
      await this.events.write(tx, source, {
        type: 'registration.completed',
        outcome: 'SUCCEEDED',
        userId,
        sessionId: session.id,
      });
      return session.token;
    });
    if (!sessionToken) return this.refuse(source);
    return { token: sessionToken, user: { id: userId, email } };
  }

  private async refuse(source: RequestSource): Promise<never> {
    await this.events.write(this.identity.client, source, {
      type: 'registration.completed',
      outcome: 'FAILED',
    });
    throw new InvalidLinkException();
  }
}
