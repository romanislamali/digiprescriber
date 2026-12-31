import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Api, cookieFrom, PASSWORD, randomEmail, randomIp, startApi } from './support/api.ts';
import { connect, withoutSecurityEvents } from './support/database.ts';

const NEW_PASSWORD = 'another synthetic phrase';

let api: Api;
let admin: Client; // prepares and inspects data only
let email: string;
let cookie: string;

const requestReset = (address = email) =>
  api.post('auth/request-password-reset', { email: address });
const reset = (token: string, password = NEW_PASSWORD) =>
  api.post('auth/reset-password', { token, password });
const signIn = (password: string) => api.post('auth/sign-in', { email, password });

async function resetLink(): Promise<string> {
  await requestReset().expect(202);
  return api.lastLinkToken();
}

beforeAll(async () => {
  api = await startApi();
  admin = await connect('DATABASE_ADMIN_URL');
});
afterAll(() => Promise.all([api.app.close(), admin.end()]));
beforeEach(async () => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  ({ email, cookie } = await api.signUp());
});
afterEach(() => vi.restoreAllMocks());

describe('password reset', () => {
  it('changes the password, ends every session, and tells the owner', async () => {
    const other = cookieFrom(await signIn(PASSWORD).expect(200));
    const response = await reset(await resetLink()).expect(204);

    expect(response.get('Set-Cookie')?.[0]).toMatch(/^__Host-digi_session=;/); // not signed in
    await api.get('auth/session', cookie).expect(401);
    await api.get('auth/session', other).expect(401);
    await signIn(PASSWORD).expect(401);
    await signIn(NEW_PASSWORD).expect(200);
    expect(api.inbox.at(-1)?.to).toBe(email);
    expect(api.inbox.at(-1)?.text).toContain('Your password was changed');
  });

  it('answers the same, with one email, whether or not the account exists', async () => {
    const unknown = randomEmail();
    const sentBefore = api.inbox.length;
    const known = await requestReset().expect(202);
    const missing = await requestReset(unknown).expect(202);

    expect(missing.body).toEqual(known.body);
    expect(api.inbox.length - sentBefore).toBe(2);
    expect(api.inbox.at(-1)?.to).toBe(unknown);
    expect(api.lastLinkToken()).toBe('');
    const { rowCount } = await admin.query(`SELECT FROM identity.users WHERE email = $1`, [
      unknown,
    ]);
    expect(rowCount).toBe(0);
  });

  it('gives no link to a disabled or unverified account', async () => {
    await admin.query(`UPDATE identity.users SET status = 'DISABLED' WHERE email = $1`, [email]);
    expect(await resetLink()).toBe('');

    const unverified = randomEmail();
    await api.post('auth/register', { email: unverified }).expect(202);
    await requestReset(unverified).expect(202);
    expect(api.lastLinkToken()).toBe('');
  });

  it('accepts one of several links, once, even at the same moment', async () => {
    const [first, second] = [await resetLink(), await resetLink()];
    const same = await Promise.all([reset(first), reset(first)]);
    expect(same.map((response) => response.status).sort()).toEqual([204, 400]);
    const response = await reset(second, 'a third synthetic phrase').expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_LINK' });
    await signIn(NEW_PASSWORD).expect(200);
  });

  it('refuses expired links, and links made for registration', async () => {
    const expired = await resetLink();
    await admin.query(
      `UPDATE identity.user_tokens
       SET created_at = now() - interval '61 minutes', expires_at = now() - interval '1 minute'
       WHERE email = $1`,
      [email],
    );
    await reset(expired).expect(400);

    await api.post('auth/register', { email: randomEmail() }).expect(202);
    await reset(api.lastLinkToken()).expect(400);
    await signIn(PASSWORD).expect(200);
  });

  it('refuses a link after the account was disabled', async () => {
    const token = await resetLink();
    await admin.query(`UPDATE identity.users SET status = 'DISABLED' WHERE email = $1`, [email]);
    await reset(token).expect(400);
  });

  it('refuses a weak password without using up the link', async () => {
    const token = await resetLink();
    const response = await reset(token, 'password1234').expect(400);
    expect(response.body).toMatchObject({ code: 'WEAK_PASSWORD' });
    await reset(token).expect(204);
  });

  it('limits emails to one address', async () => {
    for (let i = 0; i < 3; i += 1) await requestReset().expect(202);
    await requestReset().expect(429);
  });

  it('still succeeds when only the notice cannot be sent', async () => {
    const token = await resetLink();
    vi.spyOn(api.mail, 'send').mockRejectedValueOnce(new Error('synthetic'));
    await reset(token).expect(204);
    await signIn(NEW_PASSWORD).expect(200);
  });

  it('changes nothing when it cannot be recorded', async () => {
    const token = await resetLink();
    const ip = randomIp();
    await withoutSecurityEvents(admin, ip, async () => {
      await api.post('auth/reset-password', { token, password: NEW_PASSWORD }, { ip }).expect(503);
    });
    await api.get('auth/session', cookie).expect(200);
    await signIn(PASSWORD).expect(200);
    await reset(token).expect(204); // the link was not used up either
  });
});
