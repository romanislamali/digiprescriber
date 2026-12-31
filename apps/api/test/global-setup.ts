import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  requireLocalUrl,
  setUpDatabase,
  setUpRoles,
  withClient,
  withDatabase,
} from '../scripts/database-setup.ts';
import { TEST_DATABASE } from './test-database.ts';

/** Rebuilds an empty test database from the real roles and migrations. */
export default async function setup(): Promise<void> {
  await setUpRoles();
  await withClient(requireLocalUrl('DATABASE_ADMIN_URL').href, async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
  });
  await setUpDatabase(TEST_DATABASE);

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      DATABASE_MIGRATION_URL: withDatabase(
        requireLocalUrl('DATABASE_MIGRATION_URL'),
        TEST_DATABASE,
      ),
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
