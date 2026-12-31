-- PROPOSAL FOR REVIEW. Consultations and prescription drafts.
-- Design: docs/architecture/prescription-drafts.md
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL row_security = off;

-- One visit: which patient, which doctor, when. Never changed after it is created.
CREATE TABLE app.consultations (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES app.tenants (id),
  patient_id           uuid NOT NULL,
  doctor_membership_id uuid NOT NULL,
  started_at           timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT consultations_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT consultations_patient_fkey FOREIGN KEY (tenant_id, patient_id)
    REFERENCES app.patients (tenant_id, id),
  CONSTRAINT consultations_doctor_fkey FOREIGN KEY (tenant_id, doctor_membership_id)
    REFERENCES app.tenant_memberships (tenant_id, id)
);
CREATE INDEX consultations_tenant_patient_idx ON app.consultations (tenant_id, patient_id, id);
CREATE INDEX consultations_tenant_doctor_idx ON app.consultations (tenant_id, doctor_membership_id, id);

-- The working copy that autosave overwrites. It is never an official prescription: finalizing will
-- copy it into separate tables that the application can only insert into and read.
CREATE TABLE app.prescriptions (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES app.tenants (id),
  consultation_id  uuid NOT NULL,
  chief_complaints text NOT NULL DEFAULT '' CHECK (length(chief_complaints) <= 4000),
  history          text NOT NULL DEFAULT '' CHECK (length(history) <= 4000),
  examination      text NOT NULL DEFAULT '' CHECK (length(examination) <= 4000),
  diagnosis        text NOT NULL DEFAULT '' CHECK (length(diagnosis) <= 4000),
  investigations   text NOT NULL DEFAULT '' CHECK (length(investigations) <= 4000),
  advice           text NOT NULL DEFAULT '' CHECK (length(advice) <= 4000),
  follow_up        text NOT NULL DEFAULT '' CHECK (length(follow_up) <= 4000),
  medicines        jsonb NOT NULL DEFAULT '[]', -- in the doctor's order; the API validates each entry
  version          integer NOT NULL DEFAULT 1,  -- refuses a save based on stale data
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  discarded_at     timestamptz,                 -- hidden, not deleted
  CONSTRAINT prescriptions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT prescriptions_tenant_id_consultation_id_key UNIQUE (tenant_id, consultation_id),
  CONSTRAINT prescriptions_consultation_fkey FOREIGN KEY (tenant_id, consultation_id)
    REFERENCES app.consultations (tenant_id, id),
  CONSTRAINT prescriptions_medicines_check CHECK (
    CASE WHEN jsonb_typeof(medicines) = 'array'
      THEN jsonb_array_length(medicines) <= 50 AND octet_length(medicines::text) <= 200000
      ELSE false END)
);

ALTER TABLE app.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.consultations FORCE ROW LEVEL SECURITY;
ALTER TABLE app.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.prescriptions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.consultations TO digi_app, digi_owner
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));
CREATE POLICY tenant_isolation ON app.prescriptions TO digi_app, digi_owner
  USING (tenant_id = (SELECT app.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.current_tenant_id()));

-- No UPDATE on consultations, so a draft can never move to another patient, doctor or date.
-- started_at is left out, so the application cannot backdate a visit.
GRANT SELECT, INSERT (id, tenant_id, patient_id, doctor_membership_id) ON app.consultations TO digi_app;

-- No DELETE. Drafts are discarded.
GRANT SELECT, INSERT,
      UPDATE (chief_complaints, history, examination, diagnosis, investigations, advice, follow_up,
              medicines, version, updated_at, discarded_at)
  ON app.prescriptions TO digi_app;

SELECT app.assert_isolation();
COMMIT;
