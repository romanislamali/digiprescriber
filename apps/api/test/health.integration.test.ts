import 'reflect-metadata';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

let app: NestExpressApplication<Server> | undefined;

/** AppModule reads the environment on import, so load it fresh for each app. */
async function startApp(): Promise<Server> {
  vi.resetModules();
  const { AppModule } = await import('../src/app.module.js');
  const { configureApp } = await import('../src/configure-app.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
  return app.getHttpServer();
}

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

describe('health endpoints', () => {
  it('reports live and ready when PostgreSQL is reachable', async () => {
    const server = await startApp();

    await request(server).get('/health/live').expect(200, { status: 'ok' });
    const ready = await request(server).get('/health/ready').expect(200, { status: 'ok' });

    expect(ready.headers['cache-control']).toBe('no-store');
    expect(ready.headers['x-content-type-options']).toBe('nosniff');
    expect(ready.headers).not.toHaveProperty('x-powered-by');
  });

  it.each(['DATABASE_APP_URL', 'DATABASE_AUTH_URL'])(
    'stays live but not ready, without leaking details, when %s is unreachable',
    async (name) => {
      vi.stubEnv(name, 'postgresql://nobody:hidden@127.0.0.1:1/none');
      const server = await startApp();

      await request(server).get('/health/live').expect(200, { status: 'ok' });
      await request(server).get('/health/ready').expect(503, { status: 'unavailable' });
    },
  );
});
