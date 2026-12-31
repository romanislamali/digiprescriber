import 'reflect-metadata';
import type { Server } from 'node:http';
import { Controller, Get, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { configureApp } from '../configure-app.js';

const SECRET = 'marker-patient-name';

@Controller('probe')
class ProbeController {
  @Get('unexpected')
  unexpected(): never {
    throw Object.assign(new Error(`Invalid value\n  fullName: "${SECRET}"`), { code: 'P2002' });
  }

  @Get('expected')
  expected(): never {
    throw new NotFoundException();
  }
}

let app: NestExpressApplication<Server>;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [ProbeController],
    providers: [
      {
        provide: ConfigService,
        useValue: new ConfigService({ WEB_ORIGIN: 'http://127.0.0.1:5173' }),
      },
    ],
  }).compile();
  app = module.createNestApplication<NestExpressApplication<Server>>({ logger: false });
  configureApp(app);
  await app.init();
});
afterAll(() => app.close());

it('keeps error messages out of both the response and the log', async () => {
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  const response = await request(app.getHttpServer()).get('/api/v1/probe/unexpected').expect(500);

  const logged = JSON.stringify(log.mock.calls);
  log.mockRestore();
  expect(response.text).not.toContain(SECRET);
  expect(logged).not.toContain(SECRET);
  expect(logged).toContain('P2002');
  expect(logged).toContain('safe-exception.filter.test');
});

it('leaves deliberate HTTP errors unchanged', async () => {
  await request(app.getHttpServer()).get('/api/v1/probe/expected').expect(404);
});
