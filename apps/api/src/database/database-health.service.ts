import { Injectable, Logger } from '@nestjs/common';
import { AppPrismaClient, AuthPrismaClient } from './prisma-clients.js';

@Injectable()
export class DatabaseHealthService {
  private readonly logger = new Logger(DatabaseHealthService.name);

  constructor(
    private readonly app: AppPrismaClient,
    private readonly auth: AuthPrismaClient,
  ) {}

  /** Both logins must work: one failing pool leaves the API only partly usable. */
  async isReachable(): Promise<boolean> {
    const results = await Promise.all([
      this.check('tenant', this.app),
      this.check('identity', this.auth),
    ]);
    return results.every(Boolean);
  }

  private async check(name: string, client: AppPrismaClient | AuthPrismaClient): Promise<boolean> {
    try {
      await client.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      // Driver messages can contain hosts and user names; log the error type only.
      const type = error instanceof Error ? error.name : 'UnknownError';
      this.logger.error(`Database readiness check failed for the ${name} connection (${type})`);
      return false;
    }
  }
}
