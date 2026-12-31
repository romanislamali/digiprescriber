-- PROPOSAL FOR REVIEW. Shared, read-only list of registered medicines.
-- Design: docs/architecture/medicine-catalogue.md
BEGIN;
SET LOCAL lock_timeout = '5s';

-- A schema of its own: everything in "app" belongs to a tenant, and that rule keeps no exceptions.
CREATE SCHEMA catalogue;
GRANT USAGE ON SCHEMA catalogue TO digi_app;

CREATE TYPE catalogue.hidden_reason AS ENUM
  ('RAW_MATERIAL', 'VETERINARY', 'INCOMPLETE', 'DUPLICATE', 'NOT_IN_LATEST_LIST', 'REVIEWER');

-- Where the data came from, once per import.
CREATE TABLE catalogue.imports (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  source_url    text NOT NULL,
  credit        text NOT NULL,          -- shown with search results
  fetched_at    timestamptz NOT NULL,
  file_sha256   bytea NOT NULL CHECK (octet_length(file_sha256) = 32),
  record_count  integer NOT NULL CHECK (record_count > 0),
  imported_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_by   text,                   -- the qualified person who checked it, and when
  reviewed_at   timestamptz,
  CONSTRAINT imports_review_check CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL))
);

CREATE TABLE catalogue.medicines (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  source_code         text NOT NULL,    -- the identifier in the source, stable between imports
  registration_number text NOT NULL,    -- DAR number, as published; some are malformed or shared
  trade_name          text NOT NULL,
  generic_name        text NOT NULL,
  strength            text NOT NULL,    -- as published, in the order of the generic names
  form                text NOT NULL,
  company             text NOT NULL,
  hidden_reason       catalogue.hidden_reason, -- null: doctors can find it
  last_import_id      uuid NOT NULL REFERENCES catalogue.imports (id),
  search_text         text NOT NULL GENERATED ALWAYS AS (
    ' ' || regexp_replace(lower(trade_name || ' ' || generic_name || ' ' || strength || ' ' || form),
                          '[^a-z0-9.]+', ' ', 'g')) STORED,
  CONSTRAINT medicines_source_code_key UNIQUE (source_code)
);

-- Read-only. Imports run as the owner, from the deployment environment.
GRANT SELECT ON catalogue.imports, catalogue.medicines TO digi_app;

COMMIT;
