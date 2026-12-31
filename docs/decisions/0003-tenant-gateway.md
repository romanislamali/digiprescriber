# 0003. One transactional gateway for tenant data

- Status: Accepted by the product owner on 2026-12-31; implemented, except the entry points for
  background jobs and platform staff
- Date: 2026-12-31

## Context

RLS needs the tenant set on the same connection as the query. Pooled connections are reused by other tenants.

## Decision

- `WorkspaceDirectory` lists and creates workspaces, which happens before one is selected.
- `TenantDatabase.run(caller, permission, work)` is the only way to reach tenant data inside a workspace. It opens an
  interactive transaction, sets transaction-scoped context, checks membership and permission, then runs `work`.
- The raw Prisma clients are private to the database module, enforced by lint.
- Session-level `SET` and unsafe raw query methods are banned.
- Identity and platform work use separate gateways and pools. The platform gateway requires MFA.
- Tests interleave tenants on a small pool, with rollbacks, and assert that no context remains.
- Background jobs use a separate entry point with a named system actor and one tenant per transaction.
- An operation must record an audit event, written as the last statement, or it is rolled back.

## Alternatives

- **A Prisma extension wrapping every query:** convenient, but it hides transaction boundaries and
  complicates multi-step writes.
- **Setting context when a connection is checked out:** leaks if a reset is ever missed.
- **Request-wide implicit context:** less code, but the tenant and permission are no longer visible at the call.

## Consequences

- Each request adds round trips and holds a connection for the length of its transaction.
- Slow work such as password hashing, PDF rendering and external calls stays outside transactions.
- External poolers must use transaction mode.
