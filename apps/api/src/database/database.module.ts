import { Module } from '@nestjs/common';
import { DatabaseHealthService } from './database-health.service.js';
import { AppPrismaClient, AuthPrismaClient } from './prisma-clients.js';

/** The raw clients are deliberately not exported. */
@Module({
  providers: [AppPrismaClient, AuthPrismaClient, DatabaseHealthService],
  exports: [DatabaseHealthService],
})
export class DatabaseModule {}
