import { Injectable } from '@nestjs/common';
import type { Principal } from '../authorization/caller.js';
import { type IdentityClient, IdentityDatabase } from '../database/identity-database.js';
import type { SessionEndReason } from '../generated/prisma/enums.js';
import type { RequestSource } from '../http/request-context.js';
import { hashToken, newToken } from './random-token.js';

const MINUTE = 60_000;
export const IDLE_LIMIT_MS = 60 * MINUTE;
export const ABSOLUTE_LIMIT_MS = 12 * 60 * MINUTE;
const TOUCH_INTERVAL_MS = 5 * MINUTE;

const USER_AGENT_MAX = 300;

export interface Browser {
  userAgent: string | null;
  /** The session cookie it already had, if any. */
  previousToken: string | null;
}

@Injectable()
export class SessionService {
  constructor(private readonly identity: IdentityDatabase) {}

  /**
   * Always a new token, returned once; only its hash is stored. The session the browser already
   * had is ended, never reused.
   */
  async start(
    tx: IdentityClient,
    userId: string,
    browser: Browser,
    source: RequestSource,
  ): Promise<{ id: string; token: string }> {
    const now = new Date();
    if (browser.previousToken) {
      await tx.session.updateMany({
        where: { tokenHash: hashToken(browser.previousToken), revokedAt: null },
        data: { revokedAt: now, revokedReason: 'SIGNED_OUT' },
      });
    }
    const token = newToken();
    const { id } = await tx.session.create({
      select: { id: true },
      data: {
        userId,
        tokenHash: hashToken(token),
        kind: 'FULL',
        startedAt: now,
        authenticatedAt: now,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + ABSOLUTE_LIMIT_MS),
        ip: source.ip,
        userAgent: browser.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
      },
    });
    return { id, token };
  }

  /** Who the token belongs to, or null if the session cannot be used, whatever the reason. */
  async resolve(token: string): Promise<Principal | null> {
    const session = await this.identity.client.session.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        userId: true,
        kind: true,
        activeTenantId: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        user: { select: { status: true } },
      },
    });
    const now = Date.now();
    if (
      !session ||
      session.kind !== 'FULL' ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastUsedAt.getTime() + IDLE_LIMIT_MS <= now ||
      session.user.status !== 'ACTIVE'
    ) {
      return null;
    }
    if (session.lastUsedAt.getTime() + TOUCH_INTERVAL_MS <= now) {
      await this.identity.client.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { lastUsedAt: new Date(now) },
      });
    }
    const { id: sessionId, userId, activeTenantId } = session;
    return { sessionId, userId, activeTenantId };
  }

  /** Check the membership first. This only remembers the choice for the session. */
  async selectWorkspace(sessionId: string, tenantId: string): Promise<void> {
    await this.identity.client.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { activeTenantId: tenantId },
    });
  }

  /** Repeating it is harmless: the first time and reason are kept. */
  async revoke(client: IdentityClient, id: string, reason: SessionEndReason): Promise<void> {
    await client.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }
}
