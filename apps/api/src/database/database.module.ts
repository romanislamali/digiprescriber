import { Module } from '@nestjs/common';
import { AuditWriter } from './audit-writer.js';
import { CatalogueDatabase } from './catalogue-database.js';
import { DatabaseHealthService } from './database-health.service.js';
import { IdentityDatabase } from './identity-database.js';
import { AppPrismaClient, AuthPrismaClient } from './prisma-clients.js';
import { TenantDatabase } from './tenant-database.js';
import { WorkspaceDirectory } from './workspace-directory.js';

/** The raw clients and the audit writer are deliberately not exported. */
@Module({
  providers: [
    AppPrismaClient,
    AuthPrismaClient,
    AuditWriter,
    CatalogueDatabase,
    DatabaseHealthService,
    IdentityDatabase,
    TenantDatabase,
    WorkspaceDirectory,
  ],
  exports: [
    CatalogueDatabase,
    DatabaseHealthService,
    IdentityDatabase,
    TenantDatabase,
    WorkspaceDirectory,
  ],
})
export class DatabaseModule {}
