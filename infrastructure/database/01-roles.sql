-- Run once per PostgreSQL server by an administrator, before any migration.
-- Passwords are set separately and never appear in version control.

CREATE ROLE digi_owner    NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE digi_migrator LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOINHERIT;
CREATE ROLE digi_app      LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOINHERIT;
CREATE ROLE digi_auth     LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOINHERIT;
CREATE ROLE digi_platform LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOINHERIT;
-- The only role that bypasses RLS. Its credentials never reach the API server.
CREATE ROLE digi_backup   LOGIN   NOSUPERUSER BYPASSRLS   NOCREATEROLE NOCREATEDB;

-- The migrator acts as the owner from login, so digi_owner owns every object.
GRANT digi_owner TO digi_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;
ALTER ROLE digi_migrator SET role = 'digi_owner';

GRANT pg_read_all_data TO digi_backup;
ALTER ROLE digi_backup SET default_transaction_read_only = on;

ALTER ROLE digi_app      SET statement_timeout = '10s';
ALTER ROLE digi_app      SET lock_timeout = '3s';
ALTER ROLE digi_app      SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE digi_auth     SET statement_timeout = '5s';
ALTER ROLE digi_auth     SET lock_timeout = '3s';
ALTER ROLE digi_auth     SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE digi_platform SET statement_timeout = '10s';
ALTER ROLE digi_platform SET lock_timeout = '3s';
ALTER ROLE digi_platform SET idle_in_transaction_session_timeout = '10s';
