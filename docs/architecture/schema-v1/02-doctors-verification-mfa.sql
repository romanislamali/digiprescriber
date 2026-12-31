-- PROPOSAL FOR REVIEW. Future migration 2: MFA, platform staff, doctor profiles, BMDC verification.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL row_security = off;

-- ----------------------------------------------------------- platform and MFA

CREATE TYPE identity.platform_role AS ENUM
  ('PLATFORM_SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING_ADMIN');

CREATE TABLE identity.platform_staff (
  user_id    uuid PRIMARY KEY REFERENCES identity.users (id),
  roles      identity.platform_role[] NOT NULL CHECK (cardinality(roles) > 0 AND array_position(roles, NULL) IS NULL),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identity.totp_factors (
  user_id           uuid PRIMARY KEY REFERENCES identity.users (id),
  secret_ciphertext bytea NOT NULL,    -- encrypted by the API; the key is never in the database
  key_version       integer NOT NULL,
  confirmed_at      timestamptz,       -- null until the first correct code
  last_used_step    bigint,            -- stops a code being used twice
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identity.recovery_codes (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid NOT NULL REFERENCES identity.users (id),
  code_hash  bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz,
  CONSTRAINT recovery_codes_user_id_code_hash_key UNIQUE (user_id, code_hash)
);

-- Read-only to the API: staff are added and removed by an operator procedure.
GRANT SELECT ON identity.platform_staff TO digi_auth;
GRANT SELECT, INSERT, DELETE, UPDATE (confirmed_at, last_used_step) ON identity.totp_factors TO digi_auth;
GRANT SELECT, INSERT, DELETE, UPDATE (used_at) ON identity.recovery_codes TO digi_auth;

-- ----------------------------------------------------- doctors and verification

CREATE TYPE app.verification_outcome AS ENUM ('APPROVED', 'REJECTED', 'REVOKED');

CREATE TABLE app.doctor_profiles (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                uuid NOT NULL REFERENCES app.tenants (id),
  membership_id            uuid NOT NULL,
  full_name                text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  bmdc_registration_number text CHECK (length(btrim(bmdc_registration_number)) BETWEEN 1 AND 50),
  qualifications           text,
  specialty                text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_profiles_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT doctor_profiles_tenant_id_membership_id_key UNIQUE (tenant_id, membership_id),
  CONSTRAINT doctor_profiles_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES app.tenant_memberships (tenant_id, id)
);

-- Append-only: what the doctor submitted. Written by digi_app.
CREATE TABLE app.doctor_verification_requests (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                uuid NOT NULL REFERENCES app.tenants (id),
  doctor_profile_id        uuid NOT NULL,
  full_name                text NOT NULL,
  bmdc_registration_number text NOT NULL,
  submitted_at             timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT doctor_verification_requests_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT doctor_verification_requests_profile_fkey FOREIGN KEY (tenant_id, doctor_profile_id)
    REFERENCES app.doctor_profiles (tenant_id, id)
);
CREATE INDEX doctor_verification_requests_profile_idx
  ON app.doctor_verification_requests (tenant_id, doctor_profile_id);

-- Append-only: what a reviewer decided. Written only by digi_platform.
CREATE TABLE app.doctor_verification_decisions (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  sequence           bigint GENERATED ALWAYS AS IDENTITY, -- unambiguous order
  tenant_id          uuid NOT NULL REFERENCES app.tenants (id),
  request_id         uuid NOT NULL,
  outcome            app.verification_outcome NOT NULL,
  reason             text NOT NULL CHECK (length(btrim(reason)) > 0), -- what was checked, or why refused
  valid_until        date, -- only if the reviewer records an expiry
  decided_by_user_id uuid NOT NULL REFERENCES identity.users (id),
  decided_at         timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT doctor_verification_decisions_request_fkey FOREIGN KEY (tenant_id, request_id)
    REFERENCES app.doctor_verification_requests (tenant_id, id)
);
CREATE INDEX doctor_verification_decisions_request_idx
  ON app.doctor_verification_decisions (tenant_id, request_id, sequence);

ALTER TABLE app.doctor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.doctor_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE app.doctor_verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.doctor_verification_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE app.doctor_verification_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.doctor_verification_decisions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.doctor_profiles TO digi_app, digi_owner
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));
CREATE POLICY tenant_isolation ON app.doctor_verification_requests TO digi_app
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));
CREATE POLICY tenant_read ON app.doctor_verification_decisions FOR SELECT TO digi_app
  USING (tenant_id = (SELECT app.current_tenant_id()));

-- Reviewers work across tenants, on these tables only. There is no patient access.
CREATE POLICY platform_read ON app.tenants FOR SELECT TO digi_platform USING (true);
CREATE POLICY platform_update ON app.tenants FOR UPDATE TO digi_platform USING (true) WITH CHECK (true);
CREATE POLICY platform_read ON app.doctor_verification_requests FOR SELECT TO digi_platform USING (true);
CREATE POLICY platform_read ON app.doctor_verification_decisions FOR SELECT TO digi_platform USING (true);
CREATE POLICY platform_insert ON app.doctor_verification_decisions FOR INSERT TO digi_platform
  WITH CHECK (decided_by_user_id = (SELECT app.current_user_id()));
CREATE POLICY platform_insert ON app.audit_events FOR INSERT TO digi_platform
  WITH CHECK (actor_type = 'PLATFORM_STAFF' AND actor_user_id = (SELECT app.current_user_id()));

GRANT SELECT, INSERT, UPDATE (full_name, bmdc_registration_number, qualifications, specialty, updated_at)
  ON app.doctor_profiles TO digi_app;
GRANT SELECT, INSERT (id, tenant_id, doctor_profile_id, full_name, bmdc_registration_number)
  ON app.doctor_verification_requests TO digi_app;
GRANT SELECT ON app.doctor_verification_decisions TO digi_app;

GRANT USAGE ON SCHEMA app TO digi_platform;
GRANT EXECUTE ON FUNCTION app.current_user_id() TO digi_platform;
GRANT SELECT, UPDATE (status, updated_at) ON app.tenants TO digi_platform;
GRANT SELECT ON app.doctor_verification_requests TO digi_platform;
GRANT SELECT, INSERT (id, tenant_id, request_id, outcome, reason, valid_until, decided_by_user_id)
  ON app.doctor_verification_decisions TO digi_platform;
GRANT INSERT (id, tenant_id, actor_type, actor_user_id, action, outcome, resource_type, resource_id,
              changed_fields, result_count, request_id, session_id, ip)
  ON app.audit_events TO digi_platform;

-- Verified means: the latest decision is an unexpired approval, and the approved name and number
-- still match the profile. Editing either one therefore requires a new review.
-- PostgreSQL plans the body on creation, which row_security = off would refuse.
SET LOCAL row_security = on;
CREATE FUNCTION app.is_doctor_verified(profile_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce((
    SELECT d.outcome = 'APPROVED'
       AND (d.valid_until IS NULL OR d.valid_until >= (now() AT TIME ZONE 'Asia/Dhaka')::date)
       AND r.full_name = p.full_name
       AND r.bmdc_registration_number = p.bmdc_registration_number
    FROM app.doctor_profiles p
    JOIN app.doctor_verification_requests r ON r.tenant_id = p.tenant_id AND r.doctor_profile_id = p.id
    JOIN app.doctor_verification_decisions d ON d.tenant_id = r.tenant_id AND d.request_id = r.id
    WHERE p.id = is_doctor_verified.profile_id
    ORDER BY d.sequence DESC LIMIT 1), false)
$$;
SET LOCAL row_security = off;
REVOKE ALL ON FUNCTION app.is_doctor_verified(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.is_doctor_verified(uuid) TO digi_app;

SELECT app.assert_isolation();
COMMIT;
