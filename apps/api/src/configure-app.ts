import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';

/**
 * HTTP setup shared by main.ts and the integration tests. CORS stays disabled:
 * the web app reaches the API through the same origin.
 */
export function configureApp(app: INestApplication): void {
  app.use(helmet());
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.enableShutdownHooks();
}
