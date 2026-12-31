import { Module } from '@nestjs/common';
import { AuditWriter } from './audit-writer.js';
import { DatabaseHealthService } from './database-health.service.js';
import { IdentityDatabase } from './identity-database.js';
import { AppPrismaClient, AuthPrismaClient } from './prisma-clients.js';
import { TenantDatabase } from './tenant-database.js';

/** The raw clients and the audit writer are deliberately not exported. */
@Module({
  providers: [
    AppPrismaClient,
    AuthPrismaClient,
    AuditWriter,
    DatabaseHealthService,
    IdentityDatabase,
    TenantDatabase,
  ],
  exports: [DatabaseHealthService, IdentityDatabase, TenantDatabase],
})
export class DatabaseModule {}
