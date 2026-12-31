-- Run in each database by an administrator, after 01-roles.sql and before any migration.
-- Safe to run again.

DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CREATE ON DATABASE %I TO digi_owner', current_database());
  EXECUTE format(
    'GRANT CONNECT ON DATABASE %I TO digi_migrator, digi_app, digi_auth, digi_platform, digi_backup',
    current_database());
END $$;

-- "public" holds only Prisma's migration history. Runtime roles cannot use it.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO digi_owner;
