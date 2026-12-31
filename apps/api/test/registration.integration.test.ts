import 'reflect-metadata';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Server } from 'node:http';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { type EmailMessage, EmailSender } from '../src/email/email-sender.js';
import { connect, withoutSecurityEvents } from './support/database.ts';

const PASSWORD = 'synthetic horse battery';

const inbox: EmailMessage[] = [];
const send = vi.fn((message: EmailMessage): Promise<void> => {
  inbox.push(message);
  return Promise.resolve();
});

let app: NestExpressApplication<Server>;
let admin: Client; // prepares and inspects data only
let email: string;
let ip: string;

function post(path: string, body: object, from = ip) {
  return request(app.getHttpServer())
    .post(`/api/v1/auth/${path}`)
    .set('Origin', 'http://127.0.0.1:5173')
    .set('X-Forwarded-For', from)
    .send(body);
}
const register = (address = email) => post('register', { email: address });
const complete = (token: string, password = PASSWORD) =>
  post('complete-registration', { token, password });

const linkToken = (message = inbox.at(-1)) =>
  /http:\/\/127\.0\.0\.1:5173\/complete-registration#token=([\w-]{43})\n/.exec(
    message?.text ?? '',
  )?.[1] ?? '';

async function requestLink(): Promise<string> {
  await register().expect(202);
  return linkToken();
}

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailSender)
    .useValue({ send })
    .compile();
  app = module.createNestApplication<NestExpressApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  admin = await connect('DATABASE_ADMIN_URL');
});
afterAll(() => Promise.all([app.close(), admin.end()]));

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  inbox.length = 0;
  send.mockClear();
  email = `synthetic-${randomBytes(8).toString('hex')}@example.test`;
  ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
});
afterEach(() => vi.restoreAllMocks());

describe('registration', () => {
  it('goes from email address to a signed-in, verified account', async () => {
    await register(` ${email.toUpperCase()} `).expect(202, { status: 'email_sent' });
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.to).toBe(email);

    const response = await complete(linkToken()).expect(200);
    expect(response.body).toMatchObject({ user: { email } });
    const [cookie = ''] = response.get('Set-Cookie') ?? [];
    expect(cookie).toMatch(
      /^__Host-digi_session=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict$/,
    );
    await request(app.getHttpServer())
      .get('/api/v1/auth/session')
      .set('Cookie', cookie.split(';')[0] ?? '')
      .expect(200);
    await post('sign-in', { email, password: PASSWORD }).expect(200);
  });

  it('stores only the hash of the link token', async () => {
    const token = await requestLink();
    const { rows } = await admin.query<{ token_hash: Buffer; row: string }>(
      `SELECT token_hash, t::text AS row FROM identity.user_tokens t WHERE email = $1`,
      [email],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.token_hash).toEqual(createHash('sha256').update(token).digest());
    expect(rows[0]?.row).not.toContain(token);
  });

  it('answers the same for an existing account, and tells only its inbox', async () => {
    await complete(await requestLink()).expect(200);

    await register().expect(202, { status: 'email_sent' });
    expect(linkToken()).toBe('');
    expect(inbox.at(-1)?.text).toContain('http://127.0.0.1:5173/sign-in');
    await post('sign-in', { email, password: PASSWORD }).expect(200); // password unchanged
  });

  it('cannot be prepared by someone else with a password they know', async () => {
    const response = await post('register', { email, password: PASSWORD });
    expect(response.status).toBe(400);
    await register().expect(202);
    await post('sign-in', { email, password: PASSWORD }).expect(401);
  });

  it('accepts a link once, and only one of several links', async () => {
    const first = await requestLink();
    const second = await requestLink();
    await complete(second).expect(200);
    for (const token of [first, second]) {
      const response = await complete(token, 'another synthetic phrase').expect(400);
      expect(response.body).toMatchObject({ code: 'INVALID_LINK' });
    }
    await post('sign-in', { email, password: PASSWORD }).expect(200);
  });

  it('completes once when two links are used at the same moment', async () => {
    const links = [await requestLink(), await requestLink()];
    const responses = await Promise.all(links.map((token) => complete(token)));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  });

  it.each([
    [
      'expired',
      `created_at = now() - interval '61 minutes', expires_at = now() - interval '1 minute'`,
    ],
    ['for another purpose', `purpose = 'PASSWORD_RESET'`],
  ])('refuses a link that is %s', async (_, change) => {
    const token = await requestLink();
    await admin.query(`UPDATE identity.user_tokens SET ${change} WHERE email = $1`, [email]);
    const response = await complete(token).expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_LINK' });
  });

  it('refuses a link for a disabled account', async () => {
    const token = await requestLink();
    await admin.query(`UPDATE identity.users SET status = 'DISABLED' WHERE email = $1`, [email]);
    await complete(token).expect(400);
  });

  it.each(['short', 'password1234', 'aaaaaaaaaaaaaaaaaaaa'])(
    'refuses the weak password "%s" without using up the link',
    async (weak) => {
      const token = await requestLink();
      const response = await complete(token, weak).expect(400);
      expect(response.body).toMatchObject({ code: 'WEAK_PASSWORD', fields: ['password'] });
      await complete(token).expect(200);
    },
  );

  it('stops repeated emails to one address, but not to others', async () => {
    for (let i = 0; i < 3; i += 1) await register().expect(202);
    await register().expect(429);
    expect(send).toHaveBeenCalledTimes(3);
    await register(`other-${email}`).expect(202);
  });

  it('says so when the email could not be sent', async () => {
    send.mockRejectedValueOnce(new ServiceUnavailableException({ code: 'EMAIL_UNAVAILABLE' }));
    const response = await register().expect(503);
    expect(response.body).toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
  });

  it('creates and sends nothing when it cannot be recorded', async () => {
    await withoutSecurityEvents(admin, ip, async () => {
      await register().expect(503);
    });
    expect(send).not.toHaveBeenCalled();
    const { rowCount } = await admin.query(`SELECT FROM identity.users WHERE email = $1`, [email]);
    expect(rowCount).toBe(0);
  });
});
