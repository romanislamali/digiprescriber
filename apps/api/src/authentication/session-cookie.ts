import type { Request, Response } from 'express';
import { TOKEN_PATTERN } from './random-token.js';

/** Browsers accept a __Host- cookie only if it is Secure, has Path=/ and has no Domain. */
export const SESSION_COOKIE = '__Host-digi_session';

// No expiry, so closing the browser drops it. The server enforces the real limits.
const ATTRIBUTES = { secure: true, httpOnly: true, sameSite: 'strict', path: '/' } as const;

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, ATTRIBUTES);
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, ATTRIBUTES);
}

/** Null unless exactly one well-formed session cookie was sent. */
export function readSessionCookie(req: Request): string | null {
  const values = (req.get('cookie') ?? '')
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${SESSION_COOKIE}=`))
    .map((pair) => pair.slice(SESSION_COOKIE.length + 1));
  const [value] = values;
  return values.length === 1 && value && TOKEN_PATTERN.test(value) ? value : null;
}
