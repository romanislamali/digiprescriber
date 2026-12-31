import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseHealthService } from '../database/database-health.service.js';

/** Unauthenticated, so responses must never carry versions, hosts or error details. */
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseHealthService) {}

  /** The process is up. Does not touch dependencies. */
  @Get('live')
  @Header('Cache-Control', 'no-store')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** The API can serve traffic, i.e. the database answers. */
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready(): Promise<{ status: 'ok' }> {
    if (!(await this.database.isReachable())) {
      throw new ServiceUnavailableException({ status: 'unavailable' });
    }
    return { status: 'ok' };
  }
}
