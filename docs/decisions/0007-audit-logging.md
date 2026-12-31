# 0007. Transactional, append-only audit events

- Status: Accepted by the product owner on 2026-12-31; tenant audit events are
  implemented, security events and alerting are not
- Date: 2026-12-31

## Decision

- Tenant activity goes to `audit_events`, under RLS. Sign-in and account activity goes to `security_events`.
- An event commits with the change it describes, or before data from a read is returned. If the event
  fails, the operation fails.
- Failure is explicit: the API returns 503 `AUDIT_UNAVAILABLE`, and logs `audit_write_failure` with the
  request ID, which monitoring must alert on. Sign-out and session revocation still proceed.
- Refused attempts are recorded in a separate transaction.
- Events hold identifiers and field names, never clinical content, patient names, search terms or secrets.
- Runtime roles can insert events but not change or delete them.

## Alternatives

- **Application logs only:** easily lost, and hard to query or protect.
- **Asynchronous writes:** faster, but events can be lost exactly when they matter.
- **Database triggers:** capture changes but not reads, and lack the request's context.

## Consequences

- An audit outage stops clinical work, so the audit path needs monitoring from the first pilot.
- Audited reads also write to the database, so storage grows with use. Retention needs legal advice.
- The database owner can still alter events. A copy outside its control is needed before real patient data is used.
- Prisma's `create()` cannot be used with insert-only rights; the audit writer uses `createMany()`.
