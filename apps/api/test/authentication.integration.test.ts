import 'reflect-metadata';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Server } from 'node:http';
import { Controller, Get, Logger, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PasswordHasher } from '../src/authentication/password-hasher.js';
import { ROUTE_ACCESS } from '../src/authorization/route-access.js';
import { configureApp } from '../src/configure-app.js';
import { connect } from './support/database.ts';

const ORIGIN = 'http://127.0.0.1:5173';
const COOKIE = '__Host-digi_session';
const PASSWORD = 'synthetic horse battery';

@Controller('undeclared')
class UndeclaredController {
  @Get()
  read(): string {
    return 'reached';
  }
}

let app: NestExpressApplication<Server>;
let admin: Client; // prepares and inspects data only
let passwordHash: string;
let email: string;
let userId: string;
let ip: string;

const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;

async function createAccount(verified = true): Promise<{ id: string; email: string }> {
  const address = `synthetic-${randomBytes(8).toString('hex')}@example.test`;
  const { rows } = await admin.query<{ id: string }>(
    `INSERT INTO identity.users (email, email_verified_at) VALUES ($1, $2) RETURNING id`,
    [address, verified ? new Date() : null],
  );
  const id = rows[0]?.id ?? '';
  await admin.query(
    `INSERT INTO identity.password_credentials (user_id, password_hash) VALUES ($1, $2)`,
    [id, passwordHash],
  );
  return { id, email: address };
}

function post(path: string, body: object = {}, from = ip) {
  return request(app.getHttpServer())
    .post(`/api/v1/auth/${path}`)
    .set('Origin', ORIGIN)
    .set('X-Forwarded-For', from)
    .send(body);
}
const signIn = (password = PASSWORD, address = email, from = ip) =>
  post('sign-in', { email: address, password }, from);

const session = (token: string) =>
  request(app.getHttpServer()).get('/api/v1/auth/session').set('Cookie', `${COOKIE}=${token}`);

function tokenFrom(response: request.Response): string {
  const [cookie = ''] = response.get('Set-Cookie') ?? [];
  return /^__Host-digi_session=([\w-]{43});/.exec(cookie)?.[1] ?? '';
}
async function signedIn(): Promise<string> {
  return tokenFrom(await signIn().expect(200));
}
async function events(): Promise<string[]> {
  const { rows } = await admin.query<{ event: string }>(
    `SELECT type || ' ' || outcome AS event FROM identity.security_events
     WHERE ip = $1 ORDER BY occurred_at, id`,
    [ip],
  );
  return rows.map((row) => row.event);
}

beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [UndeclaredController],
  }).compile();
  app = module.createNestApplication<NestExpressApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  admin = await connect('DATABASE_ADMIN_URL');
  passwordHash = await app.get(PasswordHasher, { strict: false }).hash(PASSWORD);
});
afterAll(() => Promise.all([app.close(), admin.end()]));

beforeEach(async () => {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  ip = randomIp();
  ({ id: userId, email } = await createAccount());
});
afterEach(() => vi.restoreAllMocks());

describe('route access', () => {
  it('is declared by every route in the application', () => {
    const reflector = app.get(Reflector);
    const undeclared: string[] = [];
    let routes = 0;
    for (const module of app.get(ModulesContainer).values()) {
      for (const { metatype } of module.controllers.values()) {
        if (typeof metatype !== 'function') continue;
        const prototype = metatype.prototype as Record<string, unknown>;
        for (const name of Object.getOwnPropertyNames(prototype)) {
          const handler = prototype[name];
          if (name === 'constructor' || typeof handler !== 'function') continue;
          if (!Reflect.hasMetadata(PATH_METADATA, handler)) continue;
          routes += 1;
          const access = reflector.getAllAndOverride<unknown>(ROUTE_ACCESS, [
            handler as () => unknown,
            metatype,
          ]);
          const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod;
          if (!access) undeclared.push(`${RequestMethod[method]} ${metatype.name}.${name}`);
        }
      }
    }
    expect(routes).toBeGreaterThan(5);
    expect(undeclared).toEqual(['GET UndeclaredController.read']); // only this test's own route
  });

  it('refuses a route that does not declare it, even with a valid session', async () => {
    const token = await signedIn();
    const response = await request(app.getHttpServer())
      .get('/api/v1/undeclared')
      .set('Cookie', `${COOKIE}=${token}`)
      .expect(403);
    expect(response.text).not.toContain('reached');
  });
});

describe('sign-in', () => {
  it('sets a hardened cookie and stores only the hash of the token', async () => {
    const response = await signIn(PASSWORD, ` ${email.toUpperCase()} `).expect(200, {
      user: { id: userId, email },
    });

    const token = tokenFrom(response);
    expect(response.get('Set-Cookie')).toEqual([
      `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`,
    ]);
    expect(response.headers['cache-control']).toBe('no-store');
    const { rows } = await admin.query<{ token_hash: Buffer; row: string }>(
      `SELECT token_hash, s::text AS row FROM identity.sessions s WHERE user_id = $1`,
      [userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.token_hash).toEqual(createHash('sha256').update(token).digest());
    expect(rows[0]?.row).not.toContain(token);
    await session(token).expect(200, { user: { id: userId, email }, activeTenantId: null });
    expect(await events()).toEqual(['sign_in SUCCEEDED']);
  });

  it('answers identically for a wrong password, unknown account and disabled account', async () => {
    const wrong = await signIn('wrong password').expect(401);
    const unknown = await signIn(PASSWORD, 'nobody@example.test').expect(401);
    await admin.query(`UPDATE identity.users SET status = 'DISABLED' WHERE id = $1`, [userId]);
    const disabled = await signIn().expect(401);

    expect(wrong.body).toMatchObject({ code: 'SIGN_IN_FAILED' });
    expect(unknown.body).toEqual(wrong.body);
    expect(disabled.body).toEqual(wrong.body);
    for (const response of [wrong, unknown, disabled]) {
      expect(response.headers).not.toHaveProperty('set-cookie');
    }
    expect(await events()).toEqual(['sign_in FAILED', 'sign_in FAILED', 'sign_in DENIED']);
  });

  it('reveals an unverified email only to someone who knows the password', async () => {
    const account = await createAccount(false);
    await signIn('wrong password', account.email).expect(401);
    const response = await signIn(PASSWORD, account.email).expect(403);
    expect(response.body).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    expect(response.headers).not.toHaveProperty('set-cookie');
  });

  it('never adopts a token from the browser, and ends the session it replaces', async () => {
    const planted = randomBytes(32).toString('base64url');
    const first = tokenFrom(await signIn().set('Cookie', `${COOKIE}=${planted}`).expect(200));
    expect(first).not.toBe(planted);
    await session(planted).expect(401);

    const second = tokenFrom(await signIn().set('Cookie', `${COOKIE}=${first}`).expect(200));
    expect(second).not.toBe(first);
    await session(first).expect(401);
    await session(second).expect(200);
  });

  it('rejects unknown fields without repeating submitted values', async () => {
    const response = await post('sign-in', {
      email: 'not-an-email',
      password: PASSWORD,
      role: 'x',
    });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'INVALID_INPUT', fields: ['email'] });
    expect(response.text).not.toContain(PASSWORD);
    await post('sign-in', { email, password: PASSWORD, role: 'x' }).expect(400);
  });

  it('fails when it cannot be recorded, leaving no session', async () => {
    await admin.query(`REVOKE INSERT (type) ON identity.security_events FROM digi_auth`);
    try {
      const response = await signIn().expect(503);
      expect(response.body).toMatchObject({ code: 'AUDIT_UNAVAILABLE' });
      expect(response.headers).not.toHaveProperty('set-cookie');
    } finally {
      await admin.query(`GRANT INSERT (type) ON identity.security_events TO digi_auth`);
    }
    const { rowCount } = await admin.query(`SELECT FROM identity.sessions WHERE user_id = $1`, [
      userId,
    ]);
    expect(rowCount).toBe(0);
  });
});

describe('sign-in limits', () => {
  it('stops guessing from one address, even in parallel, but not the doctor elsewhere', async () => {
    const guesses = await Promise.all(Array.from({ length: 8 }, () => signIn('wrong password')));
    const statuses = guesses.map((response) => response.status).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);

    const refused = await signIn().expect(429); // the correct password no longer helps here
    expect(refused.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    await signIn(PASSWORD, email, randomIp()).expect(200);

    const recorded = await events();
    expect(recorded.filter((event) => event === 'sign_in.rate_limited DENIED')).toHaveLength(1);
  });

  it('limits one account across many addresses', async () => {
    await admin.query(`TRUNCATE identity.rate_limits`);
    const attempts = await Promise.all(
      Array.from({ length: 21 }, (_, i) => signIn('wrong password', email, `10.250.1.${i}`)),
    );
    expect(attempts.filter((response) => response.status === 429)).toHaveLength(1);
  });

  it('does not count successful sign-ins', async () => {
    for (let i = 0; i < 6; i += 1) await signIn().expect(200);
  });

  it('stores no email or IP address in readable form', async () => {
    await signIn('wrong password').expect(401);
    const { rows } = await admin.query<{ row: string }>(
      `SELECT r::text AS row FROM identity.rate_limits r
       UNION ALL SELECT to_jsonb(e)::text FROM identity.security_events e`,
    );
    expect(rows.map((r) => r.row).join('\n')).not.toContain(email);
  });
});

describe('sessions', () => {
  it.each([
    ['idle for 60 minutes', `last_used_at = now() - interval '60 minutes'`],
    [
      'older than 12 hours',
      `started_at = now() - interval '12 hours', expires_at = now() - interval '1 second'`,
    ],
    ['revoked', `revoked_at = now(), revoked_reason = 'REVOKED_BY_USER'`],
    [
      'waiting for a second factor',
      `kind = 'MFA_PENDING', expires_at = started_at + interval '10 minutes'`,
    ],
  ])('are refused when %s', async (_, change) => {
    const token = await signedIn();
    await session(token).expect(200);
    await admin.query(`UPDATE identity.sessions SET ${change} WHERE user_id = $1`, [userId]);
    const response = await session(token).expect(401);
    expect(response.body).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('stop on the next request after the account is disabled', async () => {
    const token = await signedIn();
    await admin.query(`UPDATE identity.users SET status = 'DISABLED' WHERE id = $1`, [userId]);
    await session(token).expect(401);
  });

  it('stay alive with use, without moving the absolute limit', async () => {
    const token = await signedIn();
    const read = async () => {
      const { rows } = await admin.query<{ idle: number; expires_at: Date }>(
        `SELECT extract(epoch FROM now() - last_used_at)::int AS idle, expires_at
         FROM identity.sessions WHERE user_id = $1`,
        [userId],
      );
      return rows[0];
    };
    await admin.query(
      `UPDATE identity.sessions SET last_used_at = now() - interval '50 minutes' WHERE user_id = $1`,
      [userId],
    );
    const before = await read();
    await session(token).expect(200);
    const after = await read();
    expect(after?.idle).toBeLessThan(60);
    expect(after?.expires_at).toEqual(before?.expires_at);
  });

  it('refuse malformed, missing and duplicated cookies', async () => {
    const token = await signedIn();
    const server = app.getHttpServer();
    await request(server).get('/api/v1/auth/session').expect(401);
    for (const cookie of [
      `${COOKIE}=short`,
      `digi_session=${token}`,
      `${COOKIE}=${token}; ${COOKIE}=${token}`,
    ]) {
      await request(server).get('/api/v1/auth/session').set('Cookie', cookie).expect(401);
    }
  });

  it('end in the database on sign-out, which can be repeated', async () => {
    const token = await signedIn();
    const response = await post('sign-out').set('Cookie', `${COOKIE}=${token}`).expect(204);
    expect(response.get('Set-Cookie')?.[0]).toMatch(
      /^__Host-digi_session=; Path=\/; Expires=Thu, 01 Jan 1970/,
    );
    await session(token).expect(401);
    await post('sign-out').set('Cookie', `${COOKIE}=${token}`).expect(204);
    expect(await events()).toEqual(['sign_in SUCCEEDED', 'sign_out SUCCEEDED']);
  });

  it('end on sign-out even when that cannot be recorded', async () => {
    const token = await signedIn();
    await admin.query(`REVOKE INSERT (type) ON identity.security_events FROM digi_auth`);
    try {
      await post('sign-out').set('Cookie', `${COOKIE}=${token}`).expect(204);
    } finally {
      await admin.query(`GRANT INSERT (type) ON identity.security_events TO digi_auth`);
    }
    await session(token).expect(401);
  });
});

describe('cross-site request protection', () => {
  const send = (headers: Record<string, string>, body = '{}') => {
    const pending = request(app.getHttpServer()).post('/api/v1/auth/sign-out');
    return pending.set({ 'Content-Type': 'application/json', ...headers }).send(body);
  };

  it.each([
    ['nothing', {}],
    ['null', { Origin: 'null' }],
    ['another site', { Origin: 'https://attacker.example' }],
    ['another port', { Origin: 'http://127.0.0.1:5174' }],
    ['another scheme', { Origin: 'https://127.0.0.1:5173' }],
    ['a lookalike prefix', { Origin: `${ORIGIN}.attacker.example` }],
    [
      'a wrong origin with a good fetch header',
      { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' },
    ],
    ['a same-site sibling', { 'Sec-Fetch-Site': 'same-site' }],
    ['a matching Host only', { Host: '127.0.0.1:5173' }],
  ])('refuses a request that sends %s', async (_, headers) => {
    const response = await send(headers).expect(403);
    expect(response.body).toMatchObject({ code: 'CROSS_ORIGIN_REFUSED' });
  });

  it('leaves the session untouched when it refuses', async () => {
    const token = await signedIn();
    await send({ Origin: 'https://attacker.example', Cookie: `${COOKIE}=${token}` }).expect(403);
    await session(token).expect(200);
  });

  it('accepts our origin, or same-origin when the browser omits Origin', async () => {
    await send({ Origin: ORIGIN }).expect(204);
    await send({ 'Sec-Fetch-Site': 'same-origin' }).expect(204);
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x'])(
    'refuses the form encoding %s',
    async (type) => {
      await send({ Origin: ORIGIN, 'Content-Type': type }).expect(415);
    },
  );
});
