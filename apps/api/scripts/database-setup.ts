// Creates the database roles and per-database privileges for local development, tests and CI.
// Production roles are created by an administrator from the same SQL files.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';

const repoRoot = resolve(import.meta.dirname, '../../..');
const LOGIN_URLS = ['DATABASE_MIGRATION_URL', 'DATABASE_APP_URL', 'DATABASE_AUTH_URL'] as const;

/** Existing environment variables win over the files, so CI can supply its own. */
export function loadDatabaseEnv(): void {
  for (const file of ['.env', '.env.database']) {
    const path = resolve(repoRoot, file);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

export function requireLocalUrl(name: string): URL {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  const url = new URL(value);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`${name} must point to this machine; this script is not for shared databases`);
  }
  return url;
}

export function withDatabase(url: URL, database: string): string {
  const copy = new URL(url);
  copy.pathname = `/${database}`;
  return copy.href;
}

export async function withClient<T>(
  connectionString: string,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

const readSql = (file: string) =>
  readFileSync(resolve(repoRoot, 'infrastructure/database', file), 'utf8');

export async function setUpRoles(): Promise<void> {
  await withClient(requireLocalUrl('DATABASE_ADMIN_URL').href, async (client) => {
    const { rowCount } = await client.query(`SELECT FROM pg_roles WHERE rolname = 'digi_owner'`);
    if (rowCount === 0) await client.query(readSql('01-roles.sql'));

    for (const name of LOGIN_URLS) {
      const { username, password } = requireLocalUrl(name);
      if (!username.startsWith('digi_')) throw new Error(`${name} must use a digi_ role`);
      const role = client.escapeIdentifier(decodeURIComponent(username));
      const secret = client.escapeLiteral(decodeURIComponent(password));
      await client.query(`ALTER ROLE ${role} PASSWORD ${secret}`);
    }
  });
}

export async function setUpDatabase(database: string): Promise<void> {
  const url = withDatabase(requireLocalUrl('DATABASE_ADMIN_URL'), database);
  await withClient(url, (client) => client.query(readSql('02-database.sql')));
}

if (import.meta.main) {
  loadDatabaseEnv();
  const database = requireLocalUrl('DATABASE_ADMIN_URL').pathname.slice(1);
  await setUpRoles();
  await setUpDatabase(database);
  process.stdout.write(`Database roles and privileges are ready in "${database}".\n`);
}
