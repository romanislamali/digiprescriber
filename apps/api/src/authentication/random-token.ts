import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits in 43 URL-safe characters. */
export const newToken = () => randomBytes(32).toString('base64url');
export const TOKEN_PATTERN = /^[\w-]{43}$/;

/** Such a token cannot be guessed, so a fast hash is enough. */
export const hashToken = (token: string) =>
  new Uint8Array(createHash('sha256').update(token).digest());
