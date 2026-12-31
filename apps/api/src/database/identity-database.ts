import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { AuthPrismaClient } from './prisma-clients.js';

/** Identity tables only. Without raw SQL, and without the tenant models this login cannot reach. */
export type IdentityClient = Pick<
  Prisma.TransactionClient,
  'user' | 'passwordCredential' | 'session' | 'userToken' | 'rateLimit' | 'securityEvent'
>;

/** Users, credentials and sessions. Lint allows only src/authentication to import this. */
@Injectable()
export class IdentityDatabase {
  readonly client: IdentityClient;

  constructor(private readonly prisma: AuthPrismaClient) {
    this.client = prisma;
  }

  transaction<T>(work: (tx: IdentityClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(tx), { maxWait: 3000, timeout: 5000 });
  }
}
