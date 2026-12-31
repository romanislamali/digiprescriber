# Schema design, version 1

- **Status:** Approved on 2026-12-31. Roles, migration 1 and the patient migration are
  implemented. Migration 2 is an approved design that is not implemented yet; the patient directory was moved ahead of
  it on request. Finalizing prescriptions still waits for migration 2.
- **Date:** 2026-12-31
- **Background:** [tenancy, identity and security architecture](../tenancy-identity-security.md)

## Files

| File                                                                                                                               | Contents                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [01-roles.sql](../../../infrastructure/database/01-roles.sql), [02-database.sql](../../../infrastructure/database/02-database.sql) | **Implemented.** Database roles and per-database privileges, run by an administrator     |
| [Migration 1](../../../apps/api/prisma/migrations/20261231130000_foundation/migration.sql)                                         | **Implemented.** Identity, sessions, tenants, memberships, audit, isolation assertions   |
| [02-doctors-verification-mfa.sql](02-doctors-verification-mfa.sql)                                                                 | Design. MFA, platform staff, doctor profiles, BMDC verification                          |
| [Migration 3](../../../apps/api/prisma/migrations/20261231200000_patients/migration.sql)                                           | **Implemented.** Patient directory                                                       |
| [90-data-migration-template.sql](90-data-migration-template.sql)                                                                   | Safe pattern for changing existing rows                                                  |
| [schema.prisma](schema.prisma)                                                                                                     | Prisma models for all three migrations; the application does not use the second part yet |

The SQL is authoritative. It holds the checks, grants, policies and functions that Prisma cannot express.

Consultations and prescription drafts came later, with their own design:
[prescription drafts](../prescription-drafts.md). The tables below do not repeat them.

**Not included:** finalized prescriptions, medicines, chambers, attachments and subscriptions. Each
needs its own review. The prescription schema must enforce doctor verification in the database.

## Tables

| Table                               | Purpose                               | Points to check                                                                |
| ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------ |
| `identity.users`                    | Sign-in identity                      | Email is unique and stored in lower case. No role or tenant.                   |
| `identity.password_credentials`     | Argon2id hash                         | Separate, so loading a user never loads the hash                               |
| `identity.sessions`                 | Browser sessions                      | Token hash only; the 12-hour limit is a database check                         |
| `identity.user_tokens`              | Email verification and password reset | Hash only, single use, at most 24 hours                                        |
| `identity.rate_limits`              | Attempt counters                      | Keys are keyed hashes, not raw emails or IP addresses                          |
| `identity.security_events`          | Sign-in and account history           | Insert-only                                                                    |
| `identity.platform_staff`           | Platform roles                        | The API can read but not change it                                             |
| `identity.totp_factors`             | Authenticator secret                  | Encrypted; the key is outside the database                                     |
| `identity.recovery_codes`           | MFA recovery                          | Hash only, single use                                                          |
| `app.tenants`                       | Workspaces                            | Tenant code cannot change `status`                                             |
| `app.tenant_memberships`            | User, roles and status in a tenant    | Several roles allowed; one membership per user per tenant                      |
| `app.audit_events`                  | Tenant activity                       | Insert-only; the database sets the time                                        |
| `app.doctor_profiles`               | Professional details                  | One per membership                                                             |
| `app.doctor_verification_requests`  | What the doctor submitted             | Append-only                                                                    |
| `app.doctor_verification_decisions` | What the reviewer decided             | Append-only; tenant code can only read it                                      |
| `app.patients`                      | One tenant's patient record           | Phone is not unique; estimated birth dates are marked; archived, never deleted |

Every reference between tenant tables pairs `tenant_id` with the ID.

## Roles and grants

S = select, I = insert, U = update of listed columns only, D = delete. A blank means no access.

| Table                            | `digi_app`                    | `digi_auth`                                | `digi_platform` |
| -------------------------------- | ----------------------------- | ------------------------------------------ | --------------- |
| `users`                          |                               | S, I, U (email, verification)              |                 |
| `password_credentials`           |                               | S, I, U                                    |                 |
| `sessions`                       |                               | S, I, D, U (tenant, last used, revocation) |                 |
| `user_tokens`, `rate_limits`     |                               | S, I, D, U (used, attempts)                |                 |
| `security_events`                |                               | I                                          |                 |
| `platform_staff`                 |                               | S                                          |                 |
| `totp_factors`, `recovery_codes` |                               | S, I, D, U (confirmed, used)               |                 |
| `tenants`                        | S, I, U (name, time zone)     |                                            | S, U (status)   |
| `tenant_memberships`             | S, I, U (name, roles, status) |                                            |                 |
| `audit_events`                   | I                             |                                            | I               |
| `doctor_profiles`                | S, I, U                       |                                            |                 |
| `doctor_verification_requests`   | S, I                          |                                            | S               |
| `doctor_verification_decisions`  | S                             |                                            | S, I            |
| `patients`                       | S, I, U                       |                                            |                 |

- No role can update `tenant_id` or any ID.
- `digi_owner` owns everything and cannot sign in. `digi_migrator` acts as the owner for migrations only.
- `digi_backup` can read everything and bypass RLS. It is read-only and never on the API server.

## RLS policies

RLS is enabled and forced on all seven `app` tables. No policy applies to `PUBLIC`.

| Table                            | Policy                             | Role                     | Command        | Rows allowed                                      |
| -------------------------------- | ---------------------------------- | ------------------------ | -------------- | ------------------------------------------------- |
| All except the append-only three | `tenant_isolation`                 | `digi_app`, `digi_owner` | All            | Current tenant                                    |
| `tenants`                        | `own_tenants`                      | `digi_app`               | Select         | The user's active workspaces, if no tenant is set |
| `tenant_memberships`             | `own_memberships`                  | `digi_app`               | Select         | The user's own rows, if no tenant is set          |
| `tenants`                        | `migration_directory`              | `digi_owner`             | Select         | All, so data migrations can visit every tenant    |
| `tenants`                        | `platform_read`, `platform_update` | `digi_platform`          | Select, update | All                                               |
| `audit_events`                   | `tenant_insert`                    | `digi_app`               | Insert         | Current tenant; user or system actor              |
| `audit_events`                   | `platform_insert`                  | `digi_platform`          | Insert         | Any tenant, signed as the current staff member    |
| `doctor_verification_requests`   | `tenant_isolation`                 | `digi_app`               | All            | Current tenant                                    |
| `doctor_verification_requests`   | `platform_read`                    | `digi_platform`          | Select         | All                                               |
| `doctor_verification_decisions`  | `tenant_read`                      | `digi_app`               | Select         | Current tenant                                    |
| `doctor_verification_decisions`  | `platform_read`                    | `digi_platform`          | Select         | All                                               |
| `doctor_verification_decisions`  | `platform_insert`                  | `digi_platform`          | Insert         | Any tenant, signed as the current staff member    |

A policy narrows what a grant allows; both must permit an operation. Platform policies cross tenants on
purpose, only on these tables, and never on patients or memberships.

## Session model

```mermaid
stateDiagram-v2
    [*] --> Pending: password correct, MFA enabled
    [*] --> Full: password correct, no MFA
    Pending --> Full: MFA correct, new token
    Pending --> [*]: 10 minutes
    Full --> Full: re-authentication, new token, same 12-hour limit
    Full --> [*]: 60 minutes idle, 12 hours, sign-out or revocation
```

A session is valid only if it is `FULL`, not revoked, before `expires_at`, used within 60 minutes, and its
user is `ACTIVE`.

| Column             | Use                                                                    |
| ------------------ | ---------------------------------------------------------------------- |
| `token_hash`       | SHA-256 of the cookie value; the lookup key                            |
| `started_at`       | Original sign-in time, copied on rotation                              |
| `expires_at`       | At most 12 hours after `started_at`; the API has no right to change it |
| `last_used_at`     | Idle limit                                                             |
| `authenticated_at` | Sensitive operations need this within 10 minutes                       |
| `mfa_verified_at`  | Required for every platform action                                     |
| `active_tenant_id` | Chosen workspace; membership is still checked every time               |

The idle limit is applied by the API so it can be tuned during the pilot. The absolute limit is a database
check, so changing it needs a migration.

## Migration strategy

**Order of work after approval.** Each step is reviewed separately.

1. Roles, and separate connection settings. Local development and CI stop using a superuser.
2. Migration 1, with isolation tests. Then the tenant gateway, sign-in and sessions.
3. Migration 2, then MFA, staff setup and the verification screens.
4. Migration 3, then the patient directory.

**Rules for every migration**

- SQL is written by hand, and `schema.prisma` is updated with it. CI applies all migrations to an empty
  database and fails if the two differ.
- It runs in one transaction with a lock timeout. It starts with `row_security = off` and ends with
  `app.assert_isolation()`.
- New tables get RLS, policies and grants in the migration that creates them.
- Data changes follow the template and are separate from structural changes.
- `prisma db push`, `migrate dev` and `migrate reset` are never used on a shared database.

**Production procedure**

1. Rehearse on a restored, protected copy or a synthetic database of similar size.
2. For data changes, run a read-only preflight and have the expected counts reviewed.
3. Take a backup and confirm that it can be restored.
4. Run `prisma migrate deploy` as `digi_migrator`, from the deployment environment only.
5. Verify: assertions pass, row counts match, the catalogue matches the approved list, and a two-tenant
   check with synthetic data passes.
6. Deploy the application.

**If something fails.** The transaction rolls back. Prisma may then report only "current transaction is
aborted", so read the PostgreSQL log for the real cause. Fix the file, mark the attempt with
`prisma migrate resolve --rolled-back`, and deploy again. Once a migration has succeeded, correct it with a
new one. Removing or renaming a column takes two releases, so the running version keeps working.

## What was tested

On 2026-12-31 these files were applied with `prisma migrate deploy` (7.10.1) to a disposable PostgreSQL 18.7
database containing synthetic data. That database has been removed.

| Check                                                                                        | Result                                             |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| SQL and `schema.prisma` compared by Prisma                                                   | No difference                                      |
| 50 checks through Prisma as the real roles: isolation, grants, sessions, audit, verification | All pass                                           |
| 300 interleaved tenant transactions and 150 context-free reads on 3 connections              | No wrong rows                                      |
| Failed audit write                                                                           | Patient change rolled back                         |
| Assertions against 13 deliberately broken schemas                                            | All reported                                       |
| Data migration template: normal run, repeat run, exceeded maximum                            | 2 rows, 0 rows, rolled back                        |
| Backfill without the safeguards                                                              | Error with the guard; silent `UPDATE 0` without it |
| Backup as `digi_backup`                                                                      | Complete                                           |

**Not tested:** anything in the API, browser or proxy (sign-in, cookies, CSRF, MFA), performance with
realistic data, external poolers, and managed hosting. These tests do not establish that the system is
secure or compliant.

## Known limits

- An attacker running arbitrary SQL as `digi_app` can choose any tenant, and as `digi_platform` can sign as
  any staff member. Preventing injection remains essential.
- Database checks do not enforce the last-owner rule, one workspace per user, or re-authentication. The API
  must, with tests.
- Verification belongs to a workspace, so a doctor joining a second one is reviewed again.
- Disabling a user and adding platform staff are operator procedures for now.
- `app.assert_isolation()` checks general rules. The exact list of policies and grants is checked by a test.

## Approved decisions

| #   | Decision                                                                                                               | Approved   |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------- |
| R1  | Patients: name required; sex, birth date or estimated age, and phone optional. To be checked with a practising doctor. | 2026-12-31 |
| R2  | Only `PLATFORM_SUPER_ADMIN` reviews BMDC registrations during the pilot                                                | 2026-12-31 |
| R3  | Finalizing a prescription needs explicit confirmation, not the password again                                          | 2026-12-31 |
| R4  | Verification is per workspace in the MVP                                                                               | 2026-12-31 |
