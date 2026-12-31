# Tenancy, identity and security architecture

- **Status:** Approved on 2026-12-31. The database roles, first migration, tenant gateway, audit writer,
  sessions, registration, sign-in, password reset, solo workspaces and the patient directory are implemented. MFA and doctor verification are not. See the
  [schema design](schema-v1/README.md).
- **Date:** 2026-12-31
- **Reviewer:** product owner
- **Related:** [architecture baseline](DigiPrescriber_Product_Architecture_and_Roadmap.md) sections 3, 6, 10 and 13; [decision records](../decisions)

SQL below illustrates the mechanism. The exact tables, grants and policies are in the schema design.

## Summary

1. All tenants share one PostgreSQL schema. Every tenant-owned table has `tenant_id` and Row-Level
   Security (RLS), enabled and forced.
2. The API can reach tenant data only through one function. It opens a transaction, sets the
   tenant context, confirms membership and permission, and then runs the query.
3. The runtime uses separate database logins for tenant data, for credentials and sessions, and for
   platform administration. None can change the schema or bypass RLS.
4. Each tenant owns its patient records. Nothing links or matches patients between tenants.
5. Browsers hold a random session token in a hardened cookie. The database holds only its hash.
6. Permissions are defined in code, denied by default, and checked against the database on every request.
7. Clinical access and its audit record commit together or not at all.
8. A doctor cannot finalize prescriptions until a platform reviewer has verified their registration.
9. Platform staff must use MFA. Doctors are encouraged to, and it becomes mandatory before broad rollout.

**What RLS does not do.** RLS stops mistakes such as a forgotten filter or a guessed ID. It does not
stop an attacker who can run arbitrary SQL as the runtime role, because that role sets its own tenant
context. RLS is defence in depth, not a substitute for preventing SQL injection. Parameterized queries,
the ban on unsafe raw SQL, and review of every raw query remain the primary controls.

Approved decisions and remaining questions are in [section 12](#12-trade-offs-decisions-and-open-questions).

## 1. Architecture and trust boundaries

```mermaid
flowchart LR
    subgraph U[Untrusted]
        B[Browser]
    end
    subgraph E[Edge]
        P[Reverse proxy, TLS]
    end
    subgraph A[API process]
        G[Origin check, session, rate limit]
        I[Identity module]
        T[Tenant gateway: context, membership, permission]
        M[Clinical modules]
    end
    subgraph D[PostgreSQL]
        ID[(Identity tables)]
        TD[(Tenant tables, RLS forced)]
    end
    O[Operator or CI: migrations]
    B -->|1| P -->|2| G
    G --> I
    G --> T --> M
    I -->|3a: digi_auth| ID
    M -->|3b: digi_app| TD
    O -->|4: digi_migrator| D
```

| Boundary              | What crosses it         | Rule                                                                                              |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------- |
| 1. Browser → proxy    | Everything a user sends | Nothing is trusted, including IDs, roles, tenant IDs and headers                                  |
| 2. Proxy → API        | Client IP address       | Forwarded headers are trusted only from the configured proxy; otherwise rate limits can be evaded |
| 3a. API → identity    | Credentials, sessions   | Only the identity module uses this connection                                                     |
| 3b. API → tenant data | Clinical data           | Only through the tenant gateway                                                                   |
| 4. Operator → schema  | Migrations              | Separate credentials that the API process never receives                                          |

### Request path

1. For unsafe methods, check the request origin (section 6).
2. Hash the cookie token and load the session and user as `digi_auth`. Reject if the session is
   expired or revoked, or the user is disabled.
3. Open a transaction as `digi_app` and set the tenant from the session and the user ID.
4. In that transaction, load the membership. Stop unless the membership and tenant are active and
   the role grants the required permission.
5. Run the operation and write its audit event.
6. Commit. The context disappears with the transaction.

Membership is read on every request, so removing someone takes effect on their next request.

## 2. Identity, tenant, membership and patient relationships

```mermaid
erDiagram
    USER ||--o{ SESSION : has
    USER ||--o{ USER_TOKEN : "verifies or resets with"
    USER ||--o{ TENANT_MEMBERSHIP : holds
    USER ||--o| PLATFORM_STAFF : "may be"
    TENANT ||--|{ TENANT_MEMBERSHIP : has
    TENANT ||--o{ PATIENT : owns
    TENANT ||--o{ AUDIT_EVENT : owns
    TENANT_MEMBERSHIP ||--o| DOCTOR_PROFILE : "practises as"
    PATIENT ||--o{ CONSULTATION : "later phase"
```

| Concept           | Class        | Meaning                                                                        |
| ----------------- | ------------ | ------------------------------------------------------------------------------ |
| User              | Identity     | A person who can sign in. Carries no tenant and no role.                       |
| Session           | Identity     | One signed-in browser, with its currently active tenant                        |
| User token        | Identity     | Hashed, single-use, short-lived token for email verification or password reset |
| Platform staff    | Identity     | Platform roles. Grants no access to any tenant.                                |
| Tenant            | Tenant root  | A doctor's workspace or a clinic                                               |
| Tenant membership | Tenant-owned | A user in a tenant: roles, status and the name shown in that tenant            |
| Doctor profile    | Tenant-owned | Professional details used on that tenant's prescriptions                       |
| Patient           | Tenant-owned | One tenant's record of a person                                                |

Rules:

- **A membership can hold several roles.** A solo doctor is `TENANT_OWNER` and `DOCTOR`. Ownership
  alone grants no clinical rights, so a non-doctor clinic owner cannot prescribe.
- **The displayed name lives on the membership**, so tenant code never needs the users table.
- **References between tenant tables include the tenant:** `(tenant_id, patient_id)`, never
  `patient_id` alone. PostgreSQL's foreign key checks bypass RLS. In our test, a plain foreign key let
  tenant A reference tenant B's patient, and the composite key rejected it.
- **Unique constraints include the tenant**, because a global one reveals that a value exists elsewhere.
- **At least one active owner** must remain in each tenant.
- **IDs are UUIDs.** They identify records and never act as access tokens.

### Creating a workspace

Registration creates only a user. After verifying their email, the user creates a workspace. One
transaction generates the tenant ID, sets it as the context, and inserts the tenant, the first
membership and the audit event. In the MVP, a user may create one workspace.

### Patients

A person treated by two tenants has two unrelated records. The system never says that a match exists
elsewhere. Phone numbers are not unique even within a tenant, because families share them. Possible
duplicates inside one tenant produce a warning, never an automatic merge.

This replaces the baseline's shared `patients` table with `patient_tenant_links` (sections 6.1 and 7.2).

Later sharing can be added without changing patient IDs:

- A separate global identity, with a link table pointing at `(tenant_id, patient_id)`. A link needs
  verification and patient involvement; a matching name or phone number is never enough.
- Consent and access-grant tables that name the source tenant, receiving tenant, scope and expiry.
- A dedicated, audited read path for granted records. The basic tenant policy stays unchanged.

No placeholder columns are added now.

## 3. Database roles and privileges

| Role            | Login | Purpose                                  | Tenant tables                                              | Identity tables          |
| --------------- | ----- | ---------------------------------------- | ---------------------------------------------------------- | ------------------------ |
| `digi_owner`    | No    | Owns every object                        | Owner, but subject to forced RLS                           | Owner                    |
| `digi_migrator` | Yes   | Runs migrations by assuming `digi_owner` | Through `digi_owner`                                       | Through `digi_owner`     |
| `digi_app`      | Yes   | API access to tenant data                | Minimum per-table grants, always under RLS                 | None                     |
| `digi_auth`     | Yes   | API access to identity data              | None                                                       | Minimum per-table grants |
| `digi_backup`   | Yes   | Backups only                             | Read-only; needs `BYPASSRLS` for a complete dump           | Read-only                |
| `digi_platform` | Yes   | API access for platform staff            | Tenant directory and doctor verification only; no patients | None                     |

- The three runtime roles are `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, own nothing and
  belong to no other role.
- No runtime role receives `TRUNCATE`, which ignores RLS. Clinical and audit tables get no `DELETE`.
- Grants are written per table in the migration that creates it. There are no blanket default grants.
- Runtime roles get statement, lock and idle-in-transaction timeouts.
- An administrator script creates the roles, because they belong to the server rather than one
  database. Migrations then manage only objects and grants.
- `digi_backup` is the one role that can bypass RLS. Its credentials stay off the API server.

Identity tables live in an `identity` schema and tenant tables in an `app` schema. `digi_app` has no
access to the `identity` schema at all, so it cannot reach password hashes or sessions.

**Trade-offs of the separate identity login**

| Benefit                                                                    | Cost                                                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| An injection flaw in clinical code cannot read password hashes or sessions | More credentials to store, rotate and monitor                                       |
| A flaw in sign-in code cannot read patients                                | More connection pools count towards the server's connection limit                   |
| Permission errors expose code that crosses the boundary                    | No transaction can span identity and tenant data                                    |
| Each login can be revoked on its own                                       | If one pool fails, the API is only partly available; readiness must check each pool |

The separation limits flaws in one query path. It does not help if the whole API process is taken
over, because that process holds all of the runtime credentials.

Local development, tests and CI use these restricted roles. Only role setup uses an administrator login.

## 4. Row-Level Security

### Context and policy

```sql
-- Unset or empty context becomes NULL, which matches no row.
CREATE FUNCTION current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON patients TO digi_app
  USING      (tenant_id = (SELECT current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT current_tenant_id()));

-- The third argument, true, limits the setting to the current transaction.
SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true);
```

`USING` hides other tenants' rows. `WITH CHECK` stops writing rows into another tenant or moving them
there. The empty-string handling matters: after a transaction, PostgreSQL leaves the setting as `''`
rather than NULL on that connection.

### Table classes

| Class                         | Policy                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| Tenant-owned                  | The policy above                                                                                 |
| `tenants`                     | The same rule on `id`, plus reading tenants where the user has a membership                      |
| `tenant_memberships`          | The same rule, plus users reading their own rows **only when no tenant is set** (workspace list) |
| Identity                      | No tenant, so no tenant RLS. Protected by grants to `digi_auth` only.                            |
| Shared reference data (later) | Read-only to `digi_app`; the medicine catalogue is one example                                   |

An automated catalogue check fails the build if any table is unclassified, or if a tenant table lacks
forced RLS, its expected policies or its expected grants. PostgreSQL combines ordinary policies with
OR, so one careless extra policy would widen access; the check compares the exact list.

### Features that can bypass RLS

| Feature                             | Rule                                                  |
| ----------------------------------- | ----------------------------------------------------- |
| Views                               | Must use `security_invoker = true`                    |
| Materialized views                  | Not allowed over tenant data; they do not support RLS |
| `SECURITY DEFINER` functions        | Not allowed without an ADR                            |
| Foreign keys and unique constraints | Must include `tenant_id`                              |
| Data migrations                     | See below                                             |

**Data migrations.** Forced RLS applies to the owner too. In our test, an owner's backfill updated
**zero rows and reported success**. The safeguards are:

- Every migration starts with `SET LOCAL row_security = off`, which turns that silent failure into an error.
- A data migration deliberately turns it back on and works **one tenant at a time** with that tenant's
  context. Tenant tables have a policy that lets the owner do this. (The first draft wrongly combined
  this with `row_security = off`, which cannot work.)
- For each tenant it compares the rows expected, changed and remaining, and the total before and after.
  It then checks that every tenant was visited and that the total is within a reviewed maximum.
- Any mismatch rolls back the whole migration.
- Every migration ends with `app.assert_isolation()`, which rejects missing or unforced RLS, unsafe
  foreign keys and unique indexes, and excessive grants.
- Append-only tables give the owner no policy, so an ordinary migration cannot rewrite history.

### Background jobs

There are no jobs yet. When they arrive:

- A job carries a tenant ID set by trusted server code and handles one tenant per transaction.
- It uses the same gateway through a separate entry point, with a named system actor and an explicit
  permission list. The gateway rechecks that the tenant is active.
- A job without a tenant fails. No job uses a bypass role.
- Work across all tenants gets the list of tenant IDs from a narrow, non-clinical source, then
  processes each tenant separately.

### Administrative operations

- Platform staff have no route to clinical data in the MVP.
- Administration uses `digi_platform`, through its own gateway. It requires a platform role, a session
  verified with MFA, and an audit event in the same transaction.
- Emergency support access is out of scope. If needed, it will require a stated reason, tenant
  approval, a time limit, and audit events the tenant can see.
- Direct production database access is an exceptional operator procedure with named accounts.

## 5. Prisma integration and connection pooling

### The tenant gateway

```ts
tenantDatabase.run(caller, 'patient.read', async (tx, context) => {
  const patients = await tx.patient.findMany({ where: { tenantId: context.tenantId } });
  context.audit({ action: 'patient.list', resourceType: 'patient', resultCount: patients.length });
  return patients;
});
```

- `run` opens an interactive transaction, which holds one connection until it ends. It sets the
  context, checks membership and permission, then calls the function.
- **The permission is a required argument.** A developer cannot get a database handle without
  naming one.
- **Recording an audit event is required.** An operation that records none is rolled back.
- Audit events are written as the last statement. If code swallows a database error, PostgreSQL turns the
  commit into a silent rollback; the audit write fails first, so success is never reported.
- To refuse a request, code throws `AuditedRefusal`. The work is rolled back, and the refusal is still recorded.
- `tx` offers only the tables features need. It has no raw SQL and no direct access to audit events.
- The raw Prisma clients stay private to the database module. Lint rules prevent
  importing them elsewhere.
- Queries still filter by `tenantId`. RLS is the second layer, not the only one.
- Raw SQL must be parameterized. `$queryRawUnsafe` and `$executeRawUnsafe` are banned by lint.

We rejected a Prisma extension that silently wraps each query. It hides transaction boundaries, and
several clinical writes must share one transaction with their audit event.

### Pooling

A pooled connection serves many tenants in turn, so any setting that outlives its transaction leaks.

| Setup                             | Safe? | Reason                                           |
| --------------------------------- | ----- | ------------------------------------------------ |
| Built-in `pg` pool                | Yes   | Context ends on commit or rollback               |
| External pooler, transaction mode | Yes   | One transaction stays on one server connection   |
| External pooler, statement mode   | No    | Does not support multi-statement transactions    |
| Session-level `SET`               | No    | Leaks to the next user of the connection; banned |

Do not hash passwords, call external services or render PDFs inside a transaction, because each open
transaction occupies a connection. Pool sizes of 10 (`digi_app`), 5
(`digi_auth`) and 2 (`digi_platform`) are starting points.

### What we tested

We ran Prisma 7.10.1 against PostgreSQL 18.7 in a disposable container, using a throwaway schema.

| Test                                                                    | Result                            |
| ----------------------------------------------------------------------- | --------------------------------- |
| Query with no tenant context                                            | 0 rows; insert rejected           |
| Tenant A reads or updates B's row by ID                                 | Not found; 0 rows changed         |
| Tenant A inserts for B, or moves its own row to B                       | Rejected                          |
| 400 interleaved tenant transactions on 2 connections, some rolled back  | 0 wrong rows                      |
| 200 context-free queries between those transactions                     | 0 rows seen                       |
| Control: session-level `SET` instead                                    | **Leaked a row**, as expected     |
| Runtime role disables RLS, assumes the owner role, truncates or deletes | Rejected                          |
| Runtime role changes its own tenant setting with raw SQL                | **Allowed**: the limit of RLS     |
| Average time per read, plain and in a tenant transaction                | 1.2 ms and 3.3 ms, on one machine |

The gateway adds several round trips per request, so the API and database must be in the same region.
The timing excludes the membership check and is not a production benchmark.

## 6. Sessions and cookies

### Cookie

`__Host-digi_session`, with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/` and no `Domain`.

- The `__Host-` prefix makes browsers refuse the cookie if it is not secure or is set for a parent domain.
- `Strict` suits this application. The page itself holds no data, and its own API calls still send the cookie.
- The value is 32 random bytes. The database stores only its SHA-256 hash. A fast hash is suitable
  because a random 256-bit token cannot be guessed, unlike a password.
- There is no setting to turn off `Secure`. Supported browsers must be checked with loopback
  development; if one refuses the cookie, development will use local HTTPS.

### Lifecycle

| Event           | Behaviour                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in         | Always creates a new token. A token supplied by the browser is never adopted.                                                                   |
| Each request    | Checks idle expiry, absolute expiry, revocation and user status                                                                                 |
| Idle expiry     | 60 minutes. Last-used time is written at most every 5 minutes. Background polling does not count as activity; autosaving a doctor's edits does. |
| Absolute expiry | 12 hours from sign-in. Rotation copies the original start time, and the database refuses a longer limit.                                        |
| Rotation        | New token, old one revoked, after re-authentication, password change, or completing or changing MFA                                             |
| Sign-out        | Revokes the session in the database, then clears the cookie                                                                                     |
| Password reset  | Revokes every session of that user                                                                                                              |
| Password change | Revokes every other session                                                                                                                     |
| User disabled   | All sessions stop on their next request                                                                                                         |
| Device list     | Users can see and revoke their own sessions                                                                                                     |
| Clean-up        | Expired sessions are deleted after a short retention period                                                                                     |

**Rotation is tied to events, not a timer.** Timed rotation makes parallel requests from one page
compete and needs a grace period in which the old token still works. The 12-hour limit bounds a stolen
token instead.

The session stores the active tenant. Switching requires a verified membership. Once users can have
several workspaces, the browser will also send the tenant it is displaying, and a mismatch will be
refused. That prevents one tab from writing into the workspace chosen in another.

### Re-authentication

These need a password (and MFA, if enabled) within the last 10 minutes: changing the password, email
or MFA settings; granting or removing roles; and every platform verification or suspension decision.
Finalizing a prescription needs explicit confirmation, not a password, to keep consultations practical.

### Protecting drafts when a session ends

- Drafts autosave to the server shortly after edits stop, and show "Saving", "Saved" or "Not saved".
- Each save sends the version it was based on. A stale version is refused, never silently overwritten.
- The interface warns before the session ends. After expiry, unsaved text stays in memory only, never in
  browser storage, and the doctor can sign in again without leaving the page.
- If a different user signs in, the unsaved text is discarded.
- Closing the tab loses edits made since the last save. The browser warns first where it can.

### MFA

| Who            | Requirement                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------- |
| Platform staff | Mandatory for super admins, support and billing. No platform action is possible without it. |
| Doctors, pilot | Optional and strongly encouraged, with a prompt after sign-in                               |

- TOTP comes first; passkeys are the planned addition. SMS is not offered as a sole second factor.
- After the password step, a user with MFA has a 10-minute pending session that can only complete MFA.
- TOTP secrets are encrypted with a key held outside the database. A code works once.
- Recovery codes are random, hashed and single-use. A password reset does not remove MFA.
- Staff accounts are created by an operator procedure that adds the role only after MFA is confirmed. The
  API cannot add platform staff.
- If a user loses both factor and codes, a person verifies their identity, the reset is recorded and all
  sessions are revoked.

**Making doctor MFA mandatory**

1. **Pilot:** optional. Measure enrolment, lockouts and support requests.
2. **End of pilot:** required for every new doctor account.
3. **Before broader rollout:** existing doctors get a dated deadline, proposed at 30 days. After it, they
   must enrol before finalizing prescriptions, and then before any access.

Broader rollout must not start until step 3 is complete and account recovery has been rehearsed.

### CSRF

**Threat.** A doctor is signed in and visits a hostile page. That page makes the browser send a request
to DigiPrescriber, hoping the session cookie goes with it. The attacker cannot read the response, but
could change data, or sign the doctor in to the attacker's account.

All of these controls apply to every state-changing request, including sign-in and sign-out:

1. The cookie is `SameSite=Strict`.
2. `Origin` must exactly equal the configured origin, which is never derived from the `Host` header. If
   `Origin` is absent, `Sec-Fetch-Site` must be `same-origin`. If both are absent, the request is refused.
3. `Content-Type` must be `application/json`, even when there is nothing to send.
4. `GET` and `HEAD` never change clinical or account state, method overrides are not supported, and CORS
   stays disabled.

| Assumption                                                   | If it is wrong                            | How it is tested                                                            |
| ------------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------- |
| Browsers do not send `Strict` cookies on cross-site requests | Controls 2 and 3 still refuse the request | Real Chromium, Firefox and WebKit, from a different site                    |
| Browsers send a truthful `Origin` on state-changing requests | Control 2 falls back or refuses           | Same browsers; plus missing, `null`, sibling, wrong port and `http` origins |
| Page scripts cannot forge `Origin` or `Sec-Fetch-Site`       | The main control fails                    | Same browsers, attempting to set both                                       |
| HTML forms cannot send `application/json`                    | Control 2 still refuses the request       | Every form encoding, including JSON disguised as `text/plain`               |
| The proxy passes these headers unchanged                     | Requests fail, or a check is weakened     | Against the deployed proxy in staging                                       |
| The web application and API share one origin                 | The design must be revisited              | Deployment check                                                            |

CSRF controls do not stop script injected into our own page (XSS). A strict Content Security Policy that
also forbids framing covers that separately. A CSRF token is not proposed; it becomes necessary if we add
form posts, cross-origin clients or browsers that send neither header.

### Passwords and sign-in

- Argon2id at or above current OWASP guidance, tuned on the production server. Parameters are stored
  with each hash, so they can be raised later. Concurrent hashing is capped to protect memory.
- Doctors sign in with a verified email address. An unverified account cannot create a workspace. Phone
  sign-in can be added later as another identifier on the same user, without changing sessions or tenants.
- Registration asks for the email address only. The password is chosen after opening the emailed link, so
  nobody can prepare an account, with a password they know, for someone else's address.
- The link token is in the URL fragment, which is not sent to servers, and the page removes it at once.
- A password reset always sends one email, even for an unknown address, so timing does not reveal accounts.
  It ends every session and does not sign the user in, so it cannot be used to skip a second factor.
- Minimum 12 characters, checked against common passwords, with no composition rules.
- Sign-in, registration and reset give the same response whether or not the account exists. Unknown
  accounts still cost one password hash, so timing reveals little.
- Reset and verification tokens are hashed, short-lived and consumed in one atomic update.

Rate limits are stored in PostgreSQL, so Redis is not needed. Starting values:

| Key              | Limit              | Purpose                                                                   |
| ---------------- | ------------------ | ------------------------------------------------------------------------- |
| Account and IP   | 5 per 15 minutes   | Password guessing                                                         |
| Account, all IPs | 20 per hour        | Distributed guessing                                                      |
| IP, all accounts | 100 per 15 minutes | Password spraying. Kept loose because mobile networks share IP addresses. |

Limits slow attempts and expire on their own. There is no permanent lockout, which would let anyone
lock a doctor out. The per-account limit can still be used to delay a doctor for a while.

### Future clients

Authentication produces one internal `Principal` (user, session, active tenant, authentication
method). Modules depend on that, not on cookies. Mobile applications can later use revocable bearer
tokens, and partners can use separately scoped credentials. A request carrying both a cookie and a
bearer token is refused, so nobody can skip the CSRF check by adding a header.

## 7. Authorization

Access requires every one of these:

| Layer        | Question                                                    | Enforced by                       |
| ------------ | ----------------------------------------------------------- | --------------------------------- |
| Session      | Who is this?                                                | Global guard                      |
| Membership   | Are they active in this tenant?                             | Tenant gateway                    |
| Permission   | Does a role allow this action?                              | Tenant gateway                    |
| Record rule  | Is it allowed for this record, for example the author only? | The module's service              |
| Verification | Is this doctor's registration verified? (finalizing only)   | Prescription service and database |
| Tenant row   | Does the row belong to this tenant?                         | RLS                               |

Role-to-permission mappings live in code, where changes are reviewed and tested. Customizable roles
can move to the database later without changing the permission names.

| Permission                                     | Owner | Doctor   | Clinic admin    | Receptionist | Assistant |
| ---------------------------------------------- | ----- | -------- | --------------- | ------------ | --------- |
| `tenant.manage`                                | Yes   |          | Yes             |              |           |
| `member.manage`                                | Yes   |          | Yes, not owners |              |           |
| `patient.read`, `patient.write` (demographics) |       | Yes      | Yes             | Yes          | Undecided |
| `clinical.read`, `clinical.write`              |       | Yes      |                 |              | Undecided |
| `prescription.draft`                           |       | Yes      |                 |              | Undecided |
| `prescription.finalize`, `prescription.void`   |       | Own only |                 |              |           |
| `audit.read`                                   | Yes   |          |                 |              |           |

The MVP enables only Owner and Doctor. Other columns show that the model extends, and need review
before use.

- **Deny by default.** Every route must declare `@Public()` or `@SignedIn()`; one that declares neither is
  refused, and a test lists them. Tenant permissions are checked by the gateway.
- **Role changes** cannot exceed the actor's own authority. Only owners can grant ownership. Role
  changes require recent password entry and are audited.
- **Request bodies never set** tenant, role, author or status. Unknown fields are rejected.
- **Another tenant's record returns 404**, exactly like a record that does not exist. A missing
  permission within one's own tenant returns 403.
- **Platform roles** are checked separately and never satisfy a tenant permission.

### Doctor verification

| Doctor's state                      | Drafts          | Finalize, sign, issue, share or produce an official PDF |
| ----------------------------------- | --------------- | ------------------------------------------------------- |
| Not submitted, pending or rejected  | Create and save | Blocked                                                 |
| Verified                            | Create and save | Allowed for their own prescriptions                     |
| Revoked, expired or details changed | Create and save | Blocked until reviewed again                            |

1. The doctor submits their name and BMDC registration number. The submission is stored unchanged.
2. A platform reviewer checks it and records an outcome with a reason. Only `digi_platform` can write
   decisions, so tenant code cannot approve a doctor.
3. Submissions and decisions are append-only. The latest decision counts, and it stops counting if the
   doctor changes their name or number.
4. The service checks verification when finalizing. The future prescription schema must also enforce it in
   the database and record which decision was relied on.

Drafts always carry a visible "Draft, not a valid prescription" mark. The product cannot stop someone
photographing or printing a screen.

**This workflow is a product control, not a legal conclusion.** Before pilot use with real patients,
qualified local advice must confirm how registration should be checked, what evidence to keep, how often to
recheck, what revocation means for prescriptions already issued, and whether the "verified" label and
electronic finalization are acceptable.

## 8. Audit logging

| Log               | Scope                      | Written by                  | Contains                                                          |
| ----------------- | -------------------------- | --------------------------- | ----------------------------------------------------------------- |
| `audit_events`    | Tenant-owned, under RLS    | `digi_app`, `digi_platform` | Patient and clinical access, changes, membership and role changes |
| `security_events` | Identity; may have no user | `digi_auth`                 | Sign-in results, sessions, password events, rate limiting         |

Each event records the time, actor, action, record type and ID, outcome, request ID, session record
ID and IP address. It **never** contains passwords, tokens, clinical text, patient names, search terms
or old and new values. Changes list field names only; prescription versions preserve the content.

- **Changes:** the event commits in the same transaction. If it cannot be written, the change fails.
- **Reads:** the event is written before data is returned. If it fails, the read fails. This favours
  accountability over availability, and makes every audited read a write.
- **Refused attempts:** written in a separate transaction, because the original one rolls back.
- **Lists and searches:** one event with the result count, not one event per patient.
- **Append-only:** `digi_app` can insert but not update or delete. Prisma's `create()` fails with
  insert-only rights because it reads the row back, so the audit writer uses `createMany()`.

### When auditing fails

| Situation                          | Result                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| Clinical read, change or export    | **Fails closed.** Nothing is returned or saved. The response is 503 with code `AUDIT_UNAVAILABLE`. |
| Doctor verification or role change | Fails closed                                                                                       |
| Sign-in, password or MFA change    | Fails closed                                                                                       |
| Refused request                    | Still refused; the missing event raises an alert                                                   |
| Sign-out and session revocation    | **Proceeds**, because leaving a session active is worse; the missing event raises an alert         |

Each failure writes an `audit_write_failure` error log with the request ID, action and a running count,
but no clinical content. Production monitoring must alert on that log entry; it is not set up yet. The interface keeps the doctor's unsaved
text and explains that the work is not saved.

The database owner could still alter history. Before real patient data is used, events should also be
copied to storage that the application and database credentials cannot modify. Application logs are
separate, short-lived and redacted.

## 9. Threat model

Assets, in order: clinical records, prescription integrity, credentials and sessions, audit history,
availability. Considered attackers: outsiders, malicious or curious tenant users, someone with a
stolen session, and platform staff.

| Threat                   | Example                                     | Controls                                                        | Remaining risk                                                  |
| ------------------------ | ------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| **Cross-tenant access**  | Changing an ID in a request                 | Tenant from session, query filter, RLS, 404                     | A flaw in the gateway itself                                    |
|                          | Developer forgets a filter                  | RLS                                                             | Low                                                             |
|                          | Context left on a pooled connection         | Transaction-scoped context only; tested under concurrency       | Low                                                             |
|                          | Linking to another tenant's record          | Composite foreign keys, catalogue check                         | Low                                                             |
|                          | SQL injection                               | Parameterized queries, unsafe raw SQL banned, limited roles     | **High impact:** an attacker could set another tenant's context |
| **Privilege escalation** | Sending `role: TENANT_OWNER`                | Strict DTOs, server-side role rules                             | Low                                                             |
|                          | Removed member keeps working                | Membership read on every request                                | A request already in progress                                   |
|                          | New route without a check                   | Deny by default, route test, permission required by the gateway | Wrong permission chosen                                         |
|                          | Platform staff read patient data            | No grants, no route                                             | Operators with production database access                       |
|                          | Unverified doctor issues a prescription     | Service and database checks; tenant code cannot write decisions | Reviewer error; a screenshot of a draft                         |
|                          | Stolen platform staff password              | Mandatory MFA, re-authentication, no patient access             | Real-time phishing of a TOTP code, until passkeys               |
| **Session theft**        | Database leak                               | Only hashes stored                                              | Low                                                             |
|                          | Script injection (XSS)                      | `HttpOnly`, React escaping, strict Content Security Policy      | A script can still act as the user while the page is open       |
|                          | Shared chamber computer                     | Idle and absolute expiry, visible sign-out, device list         | **Anyone at an unlocked screen before the idle limit**          |
|                          | Session fixation                            | New token at every sign-in                                      | Low                                                             |
|                          | Password guessing or reuse                  | Argon2id, rate limits, common-password check                    | Phishing of doctors, until MFA is mandatory                     |
| **CSRF**                 | Another site submits a request              | Strict cookie, exact origin, JSON only                          | Low                                                             |
|                          | Compromised sibling subdomain               | Exact origin check, `__Host-` cookie                            | Low                                                             |
| **Data leakage**         | Patient data in logs, errors or URLs        | Redaction, generic errors, no query logging, opaque IDs in URLs | New code paths; needs testing and review                        |
|                          | Browser or proxy caching                    | `Cache-Control: no-store` on authenticated responses            | Files the user downloads                                        |
|                          | Revealing that an account or patient exists | Uniform responses, tenant-scoped constraints                    | Small timing differences                                        |
|                          | Stolen backup                               | Encryption, separate credentials, off-site storage              | Key management, to be designed with hosting                     |
| **Tampering**            | Hiding access by editing the audit log      | Insert-only grants, off-host copy                               | Database owner, until the off-host copy exists                  |

## 10. Security test scenarios

Isolation tests run against real PostgreSQL **as `digi_app`**. The suite first asserts that its role is
not a superuser, cannot bypass RLS and owns nothing. All data is synthetic, with two or more tenants.

### Database

| ID   | Scenario                                                                                           | Expected                              |
| ---- | -------------------------------------------------------------------------------------------------- | ------------------------------------- |
| DB-1 | Catalogue check of every table, policy, grant and role attribute                                   | Matches the approved list             |
| DB-2 | Each tenant table: read and write without context                                                  | No rows; writes rejected              |
| DB-3 | Each tenant table: tenant A reads, updates or references B's rows by ID                            | No rows, no change, rejected          |
| DB-4 | Insert into, or move a row to, another tenant                                                      | Rejected                              |
| DB-5 | Interleaved tenants on a small pool, with rollbacks and timeouts                                   | No wrong rows; no context left behind |
| DB-6 | `digi_app` or `digi_platform` reads identity tables; `digi_auth` or `digi_platform` reads patients | Permission denied                     |
| DB-7 | Runtime roles disable RLS, assume roles, truncate, or edit audit events                            | Rejected                              |
| DB-8 | Migration assertions run against deliberately broken schemas                                       | Each defect is reported               |
| DB-9 | Data migration with a wrong count, a missing context or a skipped tenant                           | Rolls back                            |

DB-2 to DB-4 are generated from the table list, so a new table is covered automatically.

### API

| ID     | Scenario                                                                             | Expected                          |
| ------ | ------------------------------------------------------------------------------------ | --------------------------------- |
| API-1  | Doctor A requests, edits or searches for B's records                                 | 404 or empty, same as nonexistent |
| API-2  | Request supplies a tenant, role, author or status                                    | Rejected; nothing changes         |
| API-3  | Member removed, tenant suspended or user disabled mid-session                        | Next request refused              |
| API-4  | Every route is called without a session, and with each role                          | Matches the permission table      |
| API-5  | Last owner removes themselves; admin grants ownership                                | Refused                           |
| API-6  | Platform staff call tenant routes                                                    | Refused                           |
| API-7  | Background job with a missing, suspended or wrong tenant                             | Fails without reading data        |
| API-8  | Exports, PDFs and downloads across tenants, when built                               | Refused                           |
| API-9  | Doctor finalizes while unverified, rejected, revoked, or after changing their number | Refused; draft kept               |
| API-10 | Platform action without MFA, or without recent re-authentication                     | Refused                           |

### Sessions, CSRF and leakage

| ID      | Scenario                                                                      | Expected                                      |
| ------- | ----------------------------------------------------------------------------- | --------------------------------------------- |
| SES-1   | Reuse a token after sign-out, rotation, reset, idle expiry or absolute expiry | 401                                           |
| SES-2   | Sign in while presenting an attacker-chosen token                             | A new token is issued                         |
| SES-3   | Inspect the cookie and the stored session                                     | All attributes present; only a hash stored    |
| SES-4   | Use one reset token twice at the same time                                    | Exactly one succeeds                          |
| SES-5   | Exceed each rate limit; send forged forwarding headers                        | Limited; forged headers ignored               |
| SES-6   | Known and unknown accounts at sign-in, registration and reset                 | Same response; similar timing                 |
| CSRF-1  | Every row of the CSRF assumption table, including sign-in and sign-out        | Refused; same-origin requests still work      |
| MFA-1   | Reuse a TOTP or recovery code; use a pending session for anything else        | Refused                                       |
| DRAFT-1 | Session expires with unsaved edits; the same or a different user signs in     | Kept for the same user; discarded for another |
| LEAK-1  | Put marker values in patient fields, passwords and tokens; force errors       | Markers absent from logs, errors and audit    |
| AUD-1   | Audit write fails in each situation listed in section 8                       | Documented result, log, counter and alert     |
| AUD-2   | Each audited action, including refused attempts                               | One correct event without clinical content    |

Passing tests do not establish that the system is secure or compliant. An independent security review
and qualified Bangladesh legal advice are still required before real patient data is used.

## 11. Decision records

| ADR                                                                | Decision                                    |
| ------------------------------------------------------------------ | ------------------------------------------- |
| [0002](../decisions/0002-row-level-security-and-database-roles.md) | Forced RLS and separate database roles      |
| [0003](../decisions/0003-tenant-gateway.md)                        | One transactional gateway for tenant data   |
| [0004](../decisions/0004-tenant-owned-patients.md)                 | Tenant-owned patient records                |
| [0005](../decisions/0005-server-side-sessions.md)                  | Sessions, CSRF protection and MFA           |
| [0006](../decisions/0006-permissions-in-code.md)                   | Permissions in code and doctor verification |
| [0007](../decisions/0007-audit-logging.md)                         | Transactional, append-only audit events     |
| [0008](../decisions/0008-prescription-drafts-and-versions.md)      | Prescription drafts and finalized versions  |
| [0009](../decisions/0009-medicine-catalogue.md)                    | Shared, read-only medicine catalogue        |

The decisions are accepted.

## 12. Trade-offs, decisions and open questions

### Accepted trade-offs

- Every tenant request needs a transaction and extra round trips, in exchange for isolation that
  survives coding mistakes.
- RLS policies and grants are hand-written SQL inside Prisma migrations, because Prisma's schema does
  not express them. The catalogue check guards against drift.
- If auditing is unavailable, so is patient data.
- Doctors must wait for a review before issuing prescriptions, which slows onboarding.
- A patient seen by two tenants is entered twice.
- Rate limiting in PostgreSQL adds writes during an attack. Network-level protection belongs at the proxy.

### Assumptions

- The web application and API share one origin in production.
- The MVP has one doctor per tenant and one workspace per user.
- Email delivery will be available for verification and password reset.
- The database host allows custom roles, including one with `BYPASSRLS` for backups. **Confirm this
  before choosing a managed provider.**

### Approved decisions

| #   | Decision                                                                                | Approved   |
| --- | --------------------------------------------------------------------------------------- | ---------- |
| Q1  | Separate database login and connection pool for identity data                           | 2026-12-31 |
| Q2  | Sign-in with a verified email address; phone sign-in possible later                     | 2026-12-31 |
| Q3  | No finalizing, signing or issuing before BMDC verification; drafts allowed              | 2026-12-31 |
| Q4  | 60 minutes idle and 12 hours absolute, for the pilot                                    | 2026-12-31 |
| Q5  | MFA mandatory for all platform staff; optional for doctors in the pilot, then mandatory | 2026-12-31 |

Decisions about the exact schema are in the [schema design](schema-v1/README.md#approved-decisions).

### Can wait

- Whether doctors in one clinic see each other's patients. This must be settled before a second doctor
  can join a tenant. RLS separates tenants, not colleagues.
- What assistants may do, and custom roles.
- Retention periods for audit events, sessions and clinical records, which need legal advice.
- Hosting region, backup encryption keys and the off-host audit destination.
- Emergency support access.

### Next steps

Implementation follows the order in the [schema design](schema-v1/README.md#migration-strategy), one
reviewable step at a time.
