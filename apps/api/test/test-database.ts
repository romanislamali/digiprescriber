import { loadDatabaseEnv, requireLocalUrl, withDatabase } from '../scripts/database-setup.ts';

/** Dropped and recreated on every integration run. Never the development database. */
export const TEST_DATABASE = 'digiprescriber_test';

export function testDatabaseEnv(): Record<string, string> {
  loadDatabaseEnv();
  return Object.fromEntries(
    ['DATABASE_ADMIN_URL', 'DATABASE_APP_URL', 'DATABASE_AUTH_URL', 'DATABASE_MIGRATION_URL'].map(
      (name) => [name, withDatabase(requireLocalUrl(name), TEST_DATABASE)],
    ),
  );
}
