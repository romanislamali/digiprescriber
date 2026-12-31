# 0006. Permissions defined in code, and doctor verification

- Status: Accepted by the product owner on 2026-12-31; role permissions are
  implemented, route checks and verification are not
- Date: 2026-12-31

## Decision

- Code checks named permissions such as `prescription.finalize`, never role names.
- Role-to-permission mappings live in code. A membership can hold several roles.
- Ownership grants no clinical permission. A solo doctor holds both `TENANT_OWNER` and `DOCTOR`.
- A doctor cannot finalize, sign or issue a prescription until a platform reviewer has verified their BMDC
  registration. Unverified doctors can save drafts.
- Verification submissions and decisions are append-only. Only the platform database role can write decisions,
  and changing the name or number requires a new review.
- Platform roles are separate and never satisfy a tenant permission.
- Every route declares its access; undeclared routes fail a test and are denied.

## Alternatives

- **Permissions in database tables:** allows custom roles, but nobody needs them yet, and one bad row
  could widen access without code review.
- **One role per membership:** cannot express a solo doctor without mixing ownership and clinical rights.

## Consequences

- **The verification workflow needs local legal and regulatory validation.** It is a product control and does not
  establish compliance.
- The future prescription schema must enforce verification in the database as well as in the service.
- Someone must be available to review registrations, or onboarding stalls.
- Changing what a role can do requires a release.
- Rules about a specific record, such as finalizing only one's own prescription, stay in the module's service.
