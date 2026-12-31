import { Module } from '@nestjs/common';
import { AuditWriter } from './audit-writer.js';
import { DatabaseHealthService } from './database-health.service.js';
import { AppPrismaClient, AuthPrismaClient } from './prisma-clients.js';
import { TenantDatabase } from './tenant-database.js';

/** The raw clients and the audit writer are deliberately not exported. */
@Module({
  providers: [
    AppPrismaClient,
    AuthPrismaClient,
    AuditWriter,
    DatabaseHealthService,
    TenantDatabase,
  ],
  exports: [DatabaseHealthService, TenantDatabase],
})
export class DatabaseModule {}
