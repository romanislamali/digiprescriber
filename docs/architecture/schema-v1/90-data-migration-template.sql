-- PROPOSAL FOR REVIEW. Pattern for changing rows in RLS-protected tables.
-- Example: trim spaces around patient phone numbers.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL row_security = on; -- this migration deliberately works through the policies

DO $$
DECLARE
  max_expected constant bigint := 100000; -- reviewed upper bound, from the production preflight
  t uuid;
  before_total bigint; after_total bigint; expected bigint; changed bigint; remaining bigint;
  sum_changed bigint := 0; tenants_seen bigint := 0;
BEGIN
  LOCK TABLE app.tenants, app.patients IN SHARE ROW EXCLUSIVE MODE; -- counts cannot shift underneath us

  FOR t IN SELECT id FROM app.tenants ORDER BY id LOOP
    PERFORM set_config('app.tenant_id', t::text, true);
    tenants_seen := tenants_seen + 1;

    SELECT count(*), count(*) FILTER (WHERE phone <> btrim(phone))
      INTO before_total, expected FROM app.patients;

    UPDATE app.patients SET phone = btrim(phone) WHERE phone <> btrim(phone);
    GET DIAGNOSTICS changed = ROW_COUNT;

    SELECT count(*), count(*) FILTER (WHERE phone <> btrim(phone))
      INTO after_total, remaining FROM app.patients;

    IF changed <> expected OR remaining <> 0 OR after_total <> before_total THEN
      RAISE EXCEPTION 'tenant %: expected %, changed %, remaining %, rows % -> %',
        t, expected, changed, remaining, before_total, after_total;
    END IF;
    sum_changed := sum_changed + changed;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);

  IF tenants_seen <> (SELECT count(*) FROM app.tenants) THEN
    RAISE EXCEPTION 'not every tenant was visited';
  END IF;
  IF sum_changed > max_expected THEN
    RAISE EXCEPTION 'changed % rows, above the reviewed maximum of %', sum_changed, max_expected;
  END IF;
  RAISE NOTICE 'data migration: % tenants, % rows changed', tenants_seen, sum_changed;
END $$;

SELECT app.assert_isolation();
COMMIT;
