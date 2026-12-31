import { randomBytes, randomInt } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { type EmailMessage, EmailSender } from '../../src/email/email-sender.js';

export const PASSWORD = 'synthetic horse battery';

/** The whole API, with an in-memory inbox instead of SMTP. */
export async function startApi() {
  const inbox: EmailMessage[] = [];
  const mail = {
    send: (message: EmailMessage): Promise<void> => {
      inbox.push(message);
      return Promise.resolve();
    },
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailSender)
    .useValue(mail)
    .compile();
  const app = module.createNestApplication<NestExpressApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  const server = app.getHttpServer();

  const send =
    (method: 'post' | 'put') =>
    (path: string, body: object, { cookie = '', ip = randomIp() } = {}) =>
      request(server)
        [method](`/api/v1/${path}`)
        .set('Origin', 'http://127.0.0.1:5173')
        .set('X-Forwarded-For', ip)
        .set('Cookie', cookie)
        .send(body);
  const post = send('post');
  const put = send('put');
  const get = (path: string, cookie = '') =>
    request(server).get(`/api/v1/${path}`).set('Cookie', cookie);

  const lastLinkToken = () => /#token=([\w-]{43})\n/.exec(inbox.at(-1)?.text ?? '')?.[1] ?? '';

  /** Registers through the API, as a doctor would. */
  async function signUp(email = randomEmail()): Promise<{ email: string; cookie: string }> {
    await post('auth/register', { email }).expect(202);
    const response = await post('auth/complete-registration', {
      token: lastLinkToken(),
      password: PASSWORD,
    }).expect(200);
    return { email, cookie: cookieFrom(response) };
  }

  return { app, inbox, mail, post, put, get, lastLinkToken, signUp };
}
export type Api = Awaited<ReturnType<typeof startApi>>;

export const cookieFrom = (response: request.Response) =>
  response.get('Set-Cookie')?.[0]?.split(';')[0] ?? '';
export const randomEmail = () => `synthetic-${randomBytes(8).toString('hex')}@example.test`;
export const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
