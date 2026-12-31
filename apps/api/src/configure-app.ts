import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import helmet from 'helmet';
import { SafeExceptionFilter } from './common/safe-exception.filter.js';

/**
 * HTTP setup shared by main.ts and the tests. CORS stays disabled: the web app reaches the API
 * through the same origin.
 */
export function configureApp(app: INestApplication): void {
  app.use(helmet());
  app.useGlobalFilters(new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.enableShutdownHooks();
}
