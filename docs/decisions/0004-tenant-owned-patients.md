# 0004. Tenant-owned patient records

- Status: Accepted by the product owner on 2026-12-31; patient registration, search and editing are implemented
- Date: 2026-12-31
- Replaces: the shared `patients` and `patient_tenant_links` model in baseline sections 6.1 and 7.2

## Context

The baseline separates a shared patient identity from provider records. That needs matching, consent
and reconciliation rules that are still undecided.

## Decision

- Each patient record belongs to one tenant. No shared identity exists in the MVP.
- Records are never matched, merged or disclosed between tenants.
- Composite foreign keys that include `tenant_id` prevent references to another tenant's records.
- Phone numbers are not unique. Possible duplicates within a tenant produce a warning only.
- Future identity, consent and grants will be separate tables that refer to `(tenant_id, patient_id)`.

## Alternatives

- **A shared patient table now:** closer to the long-term vision, but any mistake crosses tenants.
- **Placeholder identity columns:** a guess at an undecided design.

## Consequences

- One person has a separate record in every tenant.
- Linking later will need a verified process involving the patient. Existing patient IDs will not change.
