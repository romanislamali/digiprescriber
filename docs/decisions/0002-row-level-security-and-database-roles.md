# 0002. Forced Row-Level Security and separate database roles

- Status: Accepted by the product owner on 2026-12-31; implemented in migration 1 and the database setup
- Date: 2026-12-31

## Context

Tenants share one schema. A single forgotten filter would expose another doctor's patients.

## Decision

- Every tenant-owned table has `tenant_id`, and RLS that is enabled and forced, from its first migration.
- Missing context matches no rows.
- `digi_owner` owns objects and cannot log in. `digi_migrator` runs migrations. `digi_app` serves
  tenant data, and `digi_auth` serves identity data. Runtime roles own nothing and are `NOBYPASSRLS`.
- Foreign keys and unique constraints on tenant tables include `tenant_id`, because their checks bypass RLS.
- Identity tables live in the `identity` schema and tenant tables in `app`. `digi_platform` serves platform
  staff and has no access to patients or identity data.
- RLS is defence in depth. Preventing SQL injection remains a separate, primary control.
- Every migration starts with `row_security = off` and ends with isolation assertions. Data migrations work
  one tenant at a time, compare expected with actual row counts, and roll back on any mismatch.
- An automated catalogue check compares tables, policies, grants and role attributes with an approved list.

## Alternatives

- **Application filters only:** one mistake exposes data.
- **A schema or database per tenant:** stronger separation, but costly to migrate and operate for many
  small tenants.
- **One runtime role:** simpler, but a flaw in clinical code could reach credentials.

## Consequences

- RLS does not contain an attacker who can run arbitrary SQL as `digi_app`.
- More credentials and pools to manage, and no transaction can span identity and tenant data.
- The separation does not help if the whole API process is compromised, because it holds every runtime credential.
- Tenant tables need a policy for `digi_owner`, so that data migrations can work within one tenant's context.
- Backups need a dedicated role with `BYPASSRLS`, which some managed providers may not allow.
- Local development, tests and CI use the restricted roles, so tests cannot pass by bypassing RLS.
