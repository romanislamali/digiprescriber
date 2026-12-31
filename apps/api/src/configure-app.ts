import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { SafeExceptionFilter } from './common/safe-exception.filter.js';
import type { Env } from './config/env.js';
import { csrfProtection } from './http/csrf.js';
import { requestContext } from './http/request-context.js';

/**
 * HTTP setup shared by main.ts and the tests. CORS stays disabled: the web app reaches the API
 * through the same origin.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.use(helmet());
  app.use(requestContext);
  app.use(csrfProtection(config.get('WEB_ORIGIN', { infer: true })));
  // The default of 100 kB is too small for a full prescription draft in Bangla.
  app.useBodyParser('json', { limit: '300kb' });
  app.useGlobalFilters(new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.enableShutdownHooks();
}
