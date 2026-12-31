import { BadRequestException } from '@nestjs/common';
import type { IdentityClient } from '../database/identity-database.js';
import type { UserTokenPurpose } from '../generated/prisma/enums.js';
import { hashToken, newToken } from './random-token.js';

export const LINK_MINUTES = 60;

/** Returns the token for the link once; only its hash is stored. */
export async function issueLinkToken(
  tx: IdentityClient,
  user: { id: string; email: string },
  purpose: UserTokenPurpose,
): Promise<string> {
  const token = newToken();
  const createdAt = new Date();
  await tx.userToken.create({
    select: { id: true },
    data: {
      userId: user.id,
      purpose,
      email: user.email,
      tokenHash: hashToken(token),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + LINK_MINUTES * 60_000),
    },
  });
  return token;
}

const usable = (token: string, purpose: UserTokenPurpose) => ({
  tokenHash: hashToken(token),
  purpose,
  usedAt: null,
  expiresAt: { gt: new Date() },
});

/** Who a link belongs to. Does not use it up, so a weak password can be corrected. */
export function findLinkOwner(client: IdentityClient, token: string, purpose: UserTokenPurpose) {
  return client.userToken.findFirst({
    where: usable(token, purpose),
    select: { userId: true, email: true },
  });
}

/**
 * Uses up this link and the user's other links for the same purpose. False if it was no longer
 * usable. The update locks the row, so of two simultaneous requests only one gets true.
 */
export async function consumeLink(
  tx: IdentityClient,
  token: string,
  purpose: UserTokenPurpose,
  userId: string,
): Promise<boolean> {
  const usedAt = new Date();
  const { count } = await tx.userToken.updateMany({
    where: { ...usable(token, purpose), userId },
    data: { usedAt },
  });
  if (count !== 1) return false;
  await tx.userToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt } });
  return true;
}

export class InvalidLinkException extends BadRequestException {
  constructor() {
    super({
      statusCode: 400,
      code: 'INVALID_LINK',
      message: 'This link has expired or was already used.',
    });
  }
}
