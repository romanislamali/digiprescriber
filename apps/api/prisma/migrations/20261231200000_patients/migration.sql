-- Patient directory. Approved design: docs/architecture/schema-v1/README.md
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL row_security = off;

CREATE TYPE app.patient_sex AS ENUM ('FEMALE', 'MALE', 'OTHER', 'UNKNOWN');

CREATE TABLE app.patients (
  id                         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                  uuid NOT NULL REFERENCES app.tenants (id),
  full_name                  text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  sex                        app.patient_sex NOT NULL DEFAULT 'UNKNOWN',
  date_of_birth              date,
  date_of_birth_is_estimated boolean NOT NULL DEFAULT false, -- true when only an age is known
  phone                      text CHECK (length(phone) <= 20), -- not unique: families share numbers
  version                    integer NOT NULL DEFAULT 1, -- refuses a save based on stale data
  created_by_membership_id   uuid NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  archived_at                timestamptz,
  CONSTRAINT patients_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT patients_created_by_fkey FOREIGN KEY (tenant_id, created_by_membership_id)
    REFERENCES app.tenant_memberships (tenant_id, id)
);
CREATE INDEX patients_tenant_name_idx ON app.patients (tenant_id, full_name);
CREATE INDEX patients_tenant_phone_idx ON app.patients (tenant_id, phone);

ALTER TABLE app.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.patients FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.patients TO digi_app, digi_owner
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));

-- No DELETE. Records are archived.
GRANT SELECT, INSERT,
      UPDATE (full_name, sex, date_of_birth, date_of_birth_is_estimated, phone, version, updated_at, archived_at)
  ON app.patients TO digi_app;

SELECT app.assert_isolation();
COMMIT;
