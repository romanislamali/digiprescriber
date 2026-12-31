import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Env } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

const CONNECTION_TIMEOUT_MS = 3000;

function options(connectionString: string, max: number) {
  return {
    adapter: new PrismaPg({
      connectionString,
      max,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    }),
  };
}

/*
 * Private to the database module; lint blocks imports from elsewhere. Both connect lazily, so the
 * API can start and report "not ready" while the database is down. Both share one generated
 * client type, but each login can reach only its own PostgreSQL schema.
 */

/** Tenant data, as digi_app. Without a tenant context, queries see no rows. */
@Injectable()
export class AppPrismaClient extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService<Env, true>) {
    super(options(config.get('DATABASE_APP_URL', { infer: true }), 10));
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

/** Users, credentials and sessions, as digi_auth. */
@Injectable()
export class AuthPrismaClient extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService<Env, true>) {
    super(options(config.get('DATABASE_AUTH_URL', { infer: true }), 5));
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
