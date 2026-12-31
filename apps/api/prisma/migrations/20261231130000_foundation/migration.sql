-- Identity, sessions, tenancy, audit and isolation assertions.
-- Approved design: docs/architecture/schema-v1/README.md
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL row_security = off; -- touching RLS-protected rows becomes an error, not a silent no-op

CREATE SCHEMA identity;
CREATE SCHEMA app;
GRANT USAGE ON SCHEMA identity TO digi_auth;
GRANT USAGE ON SCHEMA app TO digi_app;

-- ---------------------------------------------------------------- identity

CREATE TYPE identity.user_status AS ENUM ('ACTIVE', 'DISABLED');
CREATE TYPE identity.session_kind AS ENUM ('MFA_PENDING', 'FULL');
CREATE TYPE identity.session_end_reason AS ENUM
  ('SIGNED_OUT', 'ROTATED', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'MFA_CHANGED', 'REVOKED_BY_USER', 'ACCOUNT_DISABLED');
CREATE TYPE identity.user_token_purpose AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
CREATE TYPE identity.event_outcome AS ENUM ('SUCCEEDED', 'FAILED', 'DENIED');

CREATE TABLE identity.users (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  email             text NOT NULL,
  email_verified_at timestamptz,
  status            identity.user_status NOT NULL DEFAULT 'ACTIVE',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254)
);

-- Separate table, so reading a user never loads the hash by accident.
CREATE TABLE identity.password_credentials (
  user_id       uuid PRIMARY KEY REFERENCES identity.users (id),
  password_hash text NOT NULL CHECK (password_hash LIKE '$argon2id$%'),
  changed_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identity.sessions (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id          uuid NOT NULL REFERENCES identity.users (id),
  token_hash       bytea NOT NULL CHECK (octet_length(token_hash) = 32),
  kind             identity.session_kind NOT NULL,
  -- Preference only. Membership is checked on every request, so no foreign key is needed.
  active_tenant_id uuid,
  -- Original sign-in time. Copied on rotation, so rotating cannot extend the 12 hours.
  started_at       timestamptz NOT NULL,
  -- Last time the user proved who they are; used for re-authentication checks.
  authenticated_at timestamptz NOT NULL,
  mfa_verified_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at     timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  revoked_at       timestamptz,
  revoked_reason   identity.session_end_reason,
  ip               inet,
  user_agent       text CHECK (length(user_agent) <= 300),
  CONSTRAINT sessions_token_hash_key UNIQUE (token_hash),
  CONSTRAINT sessions_absolute_limit CHECK (expires_at <= started_at + interval '12 hours'),
  CONSTRAINT sessions_pending_limit CHECK (kind = 'FULL' OR expires_at <= started_at + interval '10 minutes'),
  CONSTRAINT sessions_revocation CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
);
CREATE INDEX sessions_user_id_idx ON identity.sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON identity.sessions (expires_at);

CREATE TABLE identity.user_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid NOT NULL REFERENCES identity.users (id),
  purpose    identity.user_token_purpose NOT NULL,
  email      text NOT NULL, -- the address the token was sent to
  token_hash bytea NOT NULL CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  CONSTRAINT user_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT user_tokens_lifetime CHECK (expires_at <= created_at + interval '24 hours')
);
CREATE INDEX user_tokens_user_id_idx ON identity.user_tokens (user_id);

CREATE TABLE identity.rate_limits (
  scope        text NOT NULL,
  key_hash     bytea NOT NULL, -- keyed hash of the email address and/or IP
  window_start timestamptz NOT NULL,
  attempts     integer NOT NULL DEFAULT 1,
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (scope, key_hash, window_start)
);
CREATE INDEX rate_limits_expires_at_idx ON identity.rate_limits (expires_at);

CREATE TABLE identity.security_events (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  occurred_at  timestamptz NOT NULL DEFAULT transaction_timestamp(),
  type         text NOT NULL,
  outcome      identity.event_outcome NOT NULL,
  user_id      uuid,  -- null when the account is unknown; no foreign key, so history survives
  subject_hash bytea, -- keyed hash of the attempted email address
  session_id   uuid,
  request_id   uuid NOT NULL,
  ip           inet
);
CREATE INDEX security_events_user_idx ON identity.security_events (user_id, occurred_at);

-- users.status is deliberately not updatable by the API yet.
GRANT SELECT, INSERT, UPDATE (email, email_verified_at, updated_at) ON identity.users TO digi_auth;
GRANT SELECT, INSERT, UPDATE (password_hash, changed_at) ON identity.password_credentials TO digi_auth;
-- expires_at and started_at are not updatable, so a session cannot be extended.
GRANT SELECT, INSERT, DELETE, UPDATE (active_tenant_id, last_used_at, revoked_at, revoked_reason)
  ON identity.sessions TO digi_auth;
GRANT SELECT, INSERT, DELETE, UPDATE (used_at) ON identity.user_tokens TO digi_auth;
GRANT SELECT, INSERT, DELETE, UPDATE (attempts) ON identity.rate_limits TO digi_auth;
-- occurred_at is not insertable: the database sets it. Its default is transaction_timestamp()
-- because Prisma supplies its own value for now() defaults.
GRANT INSERT (id, type, outcome, user_id, subject_hash, session_id, request_id, ip)
  ON identity.security_events TO digi_auth;

-- ------------------------------------------------------------ tenant context

-- Unset or empty context becomes NULL, which matches no row.
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
REVOKE ALL ON FUNCTION app.current_tenant_id(), app.current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_tenant_id(), app.current_user_id() TO digi_app;

-- ------------------------------------------------------------------ tenancy

CREATE TYPE app.tenant_type AS ENUM ('SOLO', 'CLINIC');
CREATE TYPE app.tenant_status AS ENUM ('ACTIVE', 'SUSPENDED');
CREATE TYPE app.tenant_role AS ENUM ('TENANT_OWNER', 'DOCTOR');
CREATE TYPE app.membership_status AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');
CREATE TYPE app.actor_type AS ENUM ('USER', 'SYSTEM', 'PLATFORM_STAFF');
CREATE TYPE app.event_outcome AS ENUM ('ALLOWED', 'DENIED');

CREATE TABLE app.tenants (
  id         uuid PRIMARY KEY,
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  type       app.tenant_type NOT NULL,
  status     app.tenant_status NOT NULL DEFAULT 'ACTIVE',
  timezone   text NOT NULL DEFAULT 'Asia/Dhaka',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.tenant_memberships (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants (id),
  user_id      uuid NOT NULL REFERENCES identity.users (id),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  roles        app.tenant_role[] NOT NULL CHECK (cardinality(roles) > 0 AND array_position(roles, NULL) IS NULL),
  status       app.membership_status NOT NULL DEFAULT 'ACTIVE',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_memberships_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT tenant_memberships_tenant_id_user_id_key UNIQUE (tenant_id, user_id)
);
CREATE INDEX tenant_memberships_user_id_idx ON app.tenant_memberships (user_id);

CREATE TABLE app.audit_events (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES app.tenants (id),
  occurred_at         timestamptz NOT NULL DEFAULT transaction_timestamp(),
  actor_type          app.actor_type NOT NULL,
  actor_user_id       uuid, -- actors and resources have no foreign keys, so history survives them
  actor_membership_id uuid,
  actor_name          text, -- the job name for SYSTEM
  action              text NOT NULL,
  outcome             app.event_outcome NOT NULL,
  resource_type       text NOT NULL,
  resource_id         uuid,
  changed_fields      text[] NOT NULL DEFAULT '{}', -- names only, never values
  result_count        integer,
  request_id          uuid NOT NULL,
  session_id          uuid,
  ip                  inet,
  CONSTRAINT audit_events_actor CHECK (
    CASE WHEN actor_type = 'SYSTEM' THEN actor_user_id IS NULL AND actor_name IS NOT NULL
         ELSE actor_user_id IS NOT NULL END)
);
CREATE INDEX audit_events_tenant_time_idx ON app.audit_events (tenant_id, occurred_at);
CREATE INDEX audit_events_tenant_resource_idx ON app.audit_events (tenant_id, resource_type, resource_id);

ALTER TABLE app.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE app.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.audit_events FORCE ROW LEVEL SECURITY;

-- digi_owner is included so reviewed data migrations can work one tenant at a time.
CREATE POLICY tenant_isolation ON app.tenants TO digi_app, digi_owner
  USING (id = (SELECT app.current_tenant_id()))
  WITH CHECK (id = (SELECT app.current_tenant_id()));
-- Data migrations need the list of tenants to loop over.
CREATE POLICY migration_directory ON app.tenants FOR SELECT TO digi_owner USING (true);

CREATE POLICY tenant_isolation ON app.tenant_memberships TO digi_app, digi_owner
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));

-- Workspace list: only while no tenant is selected, a user sees their own rows.
CREATE POLICY own_memberships ON app.tenant_memberships FOR SELECT TO digi_app
  USING ((SELECT app.current_tenant_id()) IS NULL AND user_id = (SELECT app.current_user_id()));
CREATE POLICY own_tenants ON app.tenants FOR SELECT TO digi_app
  USING ((SELECT app.current_tenant_id()) IS NULL
         AND id IN (SELECT m.tenant_id FROM app.tenant_memberships m
                    WHERE m.user_id = (SELECT app.current_user_id()) AND m.status = 'ACTIVE'));

-- Append-only tables give digi_owner no policy, so migrations cannot rewrite history.
CREATE POLICY tenant_insert ON app.audit_events FOR INSERT TO digi_app
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()) AND actor_type IN ('USER', 'SYSTEM'));

-- tenants.status and every tenant_id are not updatable by the API's tenant role.
GRANT SELECT, INSERT, UPDATE (name, timezone, updated_at) ON app.tenants TO digi_app;
GRANT SELECT, INSERT, UPDATE (display_name, roles, status, updated_at) ON app.tenant_memberships TO digi_app;
GRANT INSERT (id, tenant_id, actor_type, actor_user_id, actor_membership_id, actor_name, action, outcome,
              resource_type, resource_id, changed_fields, result_count, request_id, session_id, ip)
  ON app.audit_events TO digi_app;

-- ---------------------------------------------------------------- assertions

-- Every migration ends by calling this. It aborts the migration on any violation.
CREATE FUNCTION app.assert_isolation() RETURNS void LANGUAGE plpgsql AS $$
DECLARE problems text;
BEGIN
  WITH runtime AS (
    SELECT oid, rolname FROM pg_roles WHERE rolname IN ('digi_app', 'digi_auth', 'digi_platform')
  ), rel AS (
    SELECT c.*, n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('app', 'identity')
  ), tbl AS (
    SELECT * FROM rel WHERE relkind IN ('r', 'p')
  ), found AS (
    SELECT format('%s: RLS must be enabled and forced', relname) AS p FROM tbl
      WHERE nspname = 'app' AND NOT (relrowsecurity AND relforcerowsecurity)
    UNION ALL
    SELECT format('%s: no policy', relname) FROM tbl
      WHERE nspname = 'app' AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = tbl.oid)
    UNION ALL
    SELECT format('%s: policy %s applies to PUBLIC', relname, polname) FROM tbl JOIN pg_policy ON polrelid = tbl.oid
      WHERE 0 = ANY (polroles)
    UNION ALL
    SELECT format('%s: tenant_id uuid NOT NULL is required', relname) FROM tbl
      WHERE nspname = 'app' AND relname <> 'tenants' AND NOT EXISTS (
        SELECT FROM pg_attribute WHERE attrelid = tbl.oid AND attname = 'tenant_id' AND attnotnull AND atttypid = 'uuid'::regtype)
    UNION ALL
    SELECT format('%s: not owned by digi_owner', relname) FROM rel
      WHERE relkind IN ('r', 'p', 'v', 'S') AND pg_get_userbyid(relowner) <> 'digi_owner'
    UNION ALL
    -- Foreign keys bypass RLS, so tenant_id must be paired with tenant_id.
    SELECT format('%s: foreign key %s does not pair tenant_id', conrelid::regclass, conname) FROM pg_constraint
      WHERE contype = 'f' AND conrelid IN (SELECT oid FROM tbl WHERE nspname = 'app')
        AND confrelid IN (SELECT oid FROM tbl WHERE nspname = 'app' AND relname <> 'tenants')
        AND NOT EXISTS (
          SELECT FROM unnest(conkey, confkey) AS k (src, dst)
          JOIN pg_attribute s ON s.attrelid = conrelid AND s.attnum = k.src AND s.attname = 'tenant_id'
          JOIN pg_attribute d ON d.attrelid = confrelid AND d.attnum = k.dst AND d.attname = 'tenant_id')
    UNION ALL
    -- Unique indexes also bypass RLS. A primary key on a random or time-based UUID is acceptable.
    SELECT format('%s: unique index %s lacks tenant_id', tbl.relname, i.indexrelid::regclass)
      FROM tbl JOIN pg_index i ON i.indrelid = tbl.oid
      WHERE nspname = 'app' AND i.indisunique AND NOT i.indisprimary AND NOT EXISTS (
        SELECT FROM pg_attribute a WHERE a.attrelid = tbl.oid AND a.attnum = ANY (i.indkey) AND a.attname = 'tenant_id')
    UNION ALL
    SELECT format('%s: views need security_invoker; materialized views are not allowed', relname) FROM rel
      WHERE relkind = 'm' OR (relkind = 'v' AND NOT coalesce('security_invoker=true' = ANY (reloptions), false))
    UNION ALL
    SELECT format('%s: SECURITY DEFINER is not allowed', p.oid::regprocedure) FROM pg_proc p
      WHERE p.pronamespace IN ('app'::regnamespace, 'identity'::regnamespace) AND p.prosecdef
    UNION ALL
    SELECT format('%s: unsafe role attribute', rolname) FROM pg_roles
      WHERE rolname IN ('digi_owner', 'digi_migrator', 'digi_app', 'digi_auth', 'digi_platform')
        AND (rolsuper OR rolbypassrls OR rolcreaterole)
    UNION ALL
    SELECT format('%s: runtime role must not be a member of any role', r.rolname) FROM runtime r
      JOIN pg_auth_members m ON m.member = r.oid
    UNION ALL
    SELECT format('%s: %s has TRUNCATE, REFERENCES or TRIGGER', tbl.relname, r.rolname) FROM tbl, runtime r
      WHERE has_table_privilege(r.oid, tbl.oid, 'TRUNCATE, REFERENCES, TRIGGER')
    UNION ALL
    SELECT format('%s: %s can access identity', relname, r.rolname) FROM tbl, runtime r
      WHERE nspname = 'identity' AND r.rolname <> 'digi_auth' AND (has_schema_privilege(r.oid, 'identity', 'USAGE')
        OR has_any_column_privilege(r.oid, tbl.oid, 'SELECT, INSERT, UPDATE'))
    UNION ALL
    SELECT format('%s: digi_auth can access tenant data', relname) FROM tbl
      WHERE nspname = 'app' AND (has_schema_privilege('digi_auth', 'app', 'USAGE')
        OR has_any_column_privilege('digi_auth', tbl.oid, 'SELECT, INSERT, UPDATE'))
  )
  SELECT string_agg(p, E'\n' ORDER BY p) INTO problems FROM found;
  IF problems IS NOT NULL THEN
    RAISE EXCEPTION E'Tenant isolation assertions failed:\n%', problems;
  END IF;
END $$;
REVOKE ALL ON FUNCTION app.assert_isolation() FROM PUBLIC;

SELECT app.assert_isolation();
COMMIT;
