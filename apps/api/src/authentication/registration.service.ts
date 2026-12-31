import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { type IdentityClient, IdentityDatabase } from '../database/identity-database.js';
import { EmailSender } from '../email/email-sender.js';
import type { RequestSource } from '../http/request-context.js';
import { AttemptLimiter } from './attempt-limiter.js';
import type { SignedInUser } from './authentication.service.js';
import { IdentifierHasher } from './identifier-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { assertStrongPassword } from './password-policy.js';
import { hashToken, newToken } from './random-token.js';
import { confirmationEmail, existingAccountEmail } from './registration-emails.js';
import { SecurityEventWriter } from './security-event-writer.js';
import { type Browser, SessionService } from './session.service.js';

const LINK_MINUTES = 60;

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

    const token = newToken();
    const isNew = await this.identity.transaction(async (tx) => {
      await tx.user.createMany({ data: [{ email }], skipDuplicates: true });
      const user = await tx.user.findUniqueOrThrow({
        where: { email },
        select: { id: true, emailVerifiedAt: true },
      });
      if (!user.emailVerifiedAt) {
        const createdAt = new Date();
        await tx.userToken.create({
          select: { id: true },
          data: {
            userId: user.id,
            purpose: 'EMAIL_VERIFICATION',
            email,
            tokenHash: hashToken(token),
            createdAt,
            expiresAt: new Date(createdAt.getTime() + LINK_MINUTES * 60_000),
          },
        });
      }
      await this.events.write(tx, source, {
        type: 'registration.requested',
        outcome: 'SUCCEEDED',
        userId: user.id,
        subjectHash: this.hasher.hash('email', email),
      });
      return !user.emailVerifiedAt;
    });

    // The token is in the fragment, which browsers never send to a server or as a referrer.
    await this.email.send(
      isNew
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

    const tokenHash = hashToken(token);
    const pending = await this.findUsable(this.identity.client, tokenHash);
    if (!pending) return this.refuse(source);
    const { userId, email } = pending;
    assertStrongPassword(password, email);
    const passwordHash = await this.passwords.hash(password); // slow, so outside the transaction

    const sessionToken = await this.identity.transaction(async (tx) => {
      // Two requests may hold valid links. Only one can move the account to verified.
      const { count } = await tx.user.updateMany({
        where: { id: userId, email, status: 'ACTIVE', emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      if (count !== 1 || !(await this.findUsable(tx, tokenHash))) return null;

      await tx.userToken.updateMany({
        where: { userId, purpose: 'EMAIL_VERIFICATION', usedAt: null },
        data: { usedAt: new Date() },
      });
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

  private findUsable(client: IdentityClient, tokenHash: Uint8Array<ArrayBuffer>) {
    return client.userToken.findFirst({
      where: {
        tokenHash,
        purpose: 'EMAIL_VERIFICATION',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { userId: true, email: true },
    });
  }

  private async refuse(source: RequestSource): Promise<never> {
    await this.events.write(this.identity.client, source, {
      type: 'registration.completed',
      outcome: 'FAILED',
    });
    throw new BadRequestException({
      statusCode: 400,
      code: 'INVALID_LINK',
      message: 'This link has expired or was already used.',
    });
  }
}
