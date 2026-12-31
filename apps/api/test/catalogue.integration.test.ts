import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect } from './support/database.ts';

/*
 * The approved list. A migration that changes access must change this file too, which puts the
 * change in front of a reviewer.
 */
const POLICIES = [
  'audit_events | tenant_insert | INSERT | digi_app',
  'consultations | tenant_isolation | ALL | digi_app, digi_owner',
  'patients | tenant_isolation | ALL | digi_app, digi_owner',
  'prescriptions | tenant_isolation | ALL | digi_app, digi_owner',
  'tenant_memberships | own_memberships | SELECT | digi_app',
  'tenant_memberships | tenant_isolation | ALL | digi_app, digi_owner',
  'tenants | migration_directory | SELECT | digi_owner',
  'tenants | own_tenants | SELECT | digi_app',
  'tenants | tenant_isolation | ALL | digi_app, digi_owner',
];

const TABLE_GRANTS = [
  'app.consultations | digi_app | SELECT',
  'app.patients | digi_app | INSERT, SELECT',
  'app.prescriptions | digi_app | INSERT, SELECT',
  'app.tenant_memberships | digi_app | INSERT, SELECT',
  'app.tenants | digi_app | INSERT, SELECT',
  'catalogue.imports | digi_app | SELECT',
  'catalogue.medicines | digi_app | SELECT',
  'identity.password_credentials | digi_auth | INSERT, SELECT',
  'identity.rate_limits | digi_auth | DELETE, INSERT, SELECT',
  'identity.sessions | digi_auth | DELETE, INSERT, SELECT',
  'identity.user_tokens | digi_auth | DELETE, INSERT, SELECT',
  'identity.users | digi_auth | INSERT, SELECT',
];

const COLUMN_GRANTS = [
  'app.audit_events | digi_app | INSERT | action, actor_membership_id, actor_name, actor_type, actor_user_id, changed_fields, id, ip, outcome, request_id, resource_id, resource_type, result_count, session_id, tenant_id',
  'app.consultations | digi_app | INSERT | doctor_membership_id, id, patient_id, tenant_id',
  'app.patients | digi_app | UPDATE | archived_at, date_of_birth, date_of_birth_is_estimated, full_name, phone, sex, updated_at, version',
  'app.prescriptions | digi_app | UPDATE | advice, chief_complaints, diagnosis, discarded_at, examination, follow_up, history, investigations, medicines, updated_at, version',
  'app.tenant_memberships | digi_app | UPDATE | display_name, roles, status, updated_at',
  'app.tenants | digi_app | UPDATE | name, timezone, updated_at',
  'identity.password_credentials | digi_auth | UPDATE | changed_at, password_hash',
  'identity.rate_limits | digi_auth | UPDATE | attempts',
  'identity.security_events | digi_auth | INSERT | id, ip, outcome, request_id, session_id, subject_hash, type, user_id',
  'identity.sessions | digi_auth | UPDATE | active_tenant_id, last_used_at, revoked_at, revoked_reason',
  'identity.user_tokens | digi_auth | UPDATE | used_at',
  'identity.users | digi_auth | UPDATE | email, email_verified_at, updated_at',
];

describe('database catalogue matches the approved design', () => {
  let db: Client;
  beforeAll(async () => {
    db = await connect('DATABASE_MIGRATION_URL');
  });
  afterAll(() => db.end());

  const list = async (sql: string) =>
    (await db.query<{ line: string }>(sql)).rows.map((row) => row.line).sort();

  it('has exactly the approved policies', async () => {
    expect(
      await list(`
        SELECT concat_ws(' | ', c.relname, p.polname,
          CASE p.polcmd WHEN '*' THEN 'ALL' WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT'
                        WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END,
          (SELECT string_agg(rolname, ', ' ORDER BY rolname) FROM pg_roles WHERE oid = ANY (p.polroles))
        ) AS line
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid`),
    ).toEqual(POLICIES);
  });

  it('has exactly the approved table grants', async () => {
    expect(
      await list(`
        SELECT concat_ws(' | ', c.oid::regclass, coalesce(r.rolname, 'PUBLIC'),
          string_agg(a.privilege_type, ', ' ORDER BY a.privilege_type)) AS line
        FROM pg_class c
        CROSS JOIN LATERAL aclexplode(c.relacl) a
        LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE c.relnamespace::regnamespace::text IN ('app', 'identity', 'catalogue', 'public')
          AND a.grantee <> c.relowner
        GROUP BY c.oid, r.rolname`),
    ).toEqual(TABLE_GRANTS);
  });

  it('has exactly the approved column grants', async () => {
    expect(
      await list(`
        SELECT concat_ws(' | ', t.attrelid::regclass, coalesce(r.rolname, 'PUBLIC'), a.privilege_type,
          string_agg(t.attname, ', ' ORDER BY t.attname)) AS line
        FROM pg_attribute t
        CROSS JOIN LATERAL aclexplode(t.attacl) a
        LEFT JOIN pg_roles r ON r.oid = a.grantee
        JOIN pg_class c ON c.oid = t.attrelid
        WHERE c.relnamespace::regnamespace::text IN ('app', 'identity', 'catalogue', 'public')
        GROUP BY t.attrelid, r.rolname, a.privilege_type`),
    ).toEqual(COLUMN_GRANTS);
  });

  it('lets only the backup role bypass RLS, and makes no digi_ role a superuser', async () => {
    expect(
      await list(`
        SELECT concat_ws(' | ', rolname, CASE WHEN rolcanlogin THEN 'login' ELSE 'no login' END,
          CASE WHEN rolbypassrls THEN 'bypasses RLS' ELSE 'subject to RLS' END) AS line
        FROM pg_roles
        WHERE rolname LIKE 'digi\\_%' AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb`),
    ).toEqual([
      'digi_app | login | subject to RLS',
      'digi_auth | login | subject to RLS',
      'digi_backup | login | bypasses RLS',
      'digi_migrator | login | subject to RLS',
      'digi_owner | no login | subject to RLS',
      'digi_platform | login | subject to RLS',
    ]);
  });

  it.each(['digi_app', 'digi_auth', 'digi_platform'])('%s owns nothing', async (role) => {
    expect(
      await list(
        `SELECT oid::regclass::text AS line FROM pg_class WHERE relowner = '${role}'::regrole`,
      ),
    ).toEqual([]);
  });

  describe('app.assert_isolation()', () => {
    const assertAfter = async (change: string) => {
      await db.query('BEGIN');
      try {
        await db.query(change);
        await db.query('SELECT app.assert_isolation()');
      } finally {
        await db.query('ROLLBACK');
      }
    };
    const table = (columns: string, extra = '') => `CREATE TABLE app.t (${columns});
      ALTER TABLE app.t ENABLE ROW LEVEL SECURITY; ALTER TABLE app.t FORCE ROW LEVEL SECURITY;
      CREATE POLICY p ON app.t TO digi_app USING (true); ${extra}`;

    it('accepts the current schema', async () => {
      await expect(assertAfter('SELECT 1')).resolves.toBeUndefined();
    });

    it.each([
      [
        'a table without RLS',
        'CREATE TABLE app.t (id uuid PRIMARY KEY, tenant_id uuid NOT NULL)',
        /enabled and forced/,
      ],
      [
        'RLS that is not forced',
        'ALTER TABLE app.tenants NO FORCE ROW LEVEL SECURITY',
        /enabled and forced/,
      ],
      ['a table without tenant_id', table('id uuid PRIMARY KEY'), /tenant_id uuid NOT NULL/],
      [
        'a foreign key without tenant_id',
        table(
          'id uuid PRIMARY KEY, tenant_id uuid NOT NULL, m uuid REFERENCES app.tenant_memberships (id)',
        ),
        /does not pair tenant_id/,
      ],
      [
        'a unique index without tenant_id',
        'CREATE UNIQUE INDEX x ON app.tenant_memberships (display_name)',
        /lacks tenant_id/,
      ],
      ['a policy for PUBLIC', 'CREATE POLICY p ON app.tenants USING (true)', /applies to PUBLIC/],
      [
        'a view that bypasses RLS',
        'CREATE VIEW app.v AS SELECT * FROM app.tenants',
        /security_invoker/,
      ],
      ['a materialized view', 'CREATE MATERIALIZED VIEW app.v AS SELECT 1 AS a', /materialized/],
      [
        'a SECURITY DEFINER function',
        `CREATE FUNCTION app.f() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'`,
        /SECURITY DEFINER/,
      ],
      ['a TRUNCATE grant', 'GRANT TRUNCATE ON app.tenants TO digi_app', /TRUNCATE/],
      [
        'digi_app reading a token hash',
        'GRANT SELECT (token_hash) ON identity.sessions TO digi_app',
        /digi_app can access identity/,
      ],
      [
        'digi_platform reading users',
        'GRANT SELECT ON identity.users TO digi_platform',
        /digi_platform can access identity/,
      ],
      [
        'digi_auth reading tenant data',
        'GRANT SELECT ON app.tenants TO digi_auth',
        /digi_auth can access tenant data/,
      ],
    ])('rejects %s', async (_name, change, message) => {
      await expect(assertAfter(change)).rejects.toThrow(message);
    });
  });

  it('refuses a data change that forgets RLS, instead of silently changing nothing', async () => {
    await db.query('BEGIN');
    try {
      await db.query('SET LOCAL row_security = off');
      await expect(db.query(`UPDATE app.tenants SET name = 'x'`)).rejects.toThrow(
        /affected by row-level security/,
      );
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
