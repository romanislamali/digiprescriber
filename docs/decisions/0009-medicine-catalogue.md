# 0009. A shared, read-only medicine catalogue

- Status: Accepted by the product owner on 2026-12-31
- Date: 2026-12-31

## Context

Doctors need to find medicines quickly. The only official machine-readable source found is the DGDA list
published by DGHS. It mixes human and animal medicines, and its reuse terms are not stated.

## Decision

- Medicines are shared reference data in their own schema, which the application can only read.
- Unsuitable records are imported but hidden with a reason, and a qualified person reviews the list.
- PostgreSQL does the searching. A misspelt name finds nothing rather than a similar one.
- Drafts copy the text and keep a reference to the product. Later imports never change them.

Details: [medicine catalogue](../architecture/medicine-catalogue.md).

## Alternatives

- **MedEx or datasets copied from it:** richer, but its terms forbid extraction.
- **Asking the DGHS server for each search:** always current, but writing would depend on another service and
  tell it what doctors search for.
- **Search that tolerates spelling mistakes:** convenient, but can offer a different medicine with a similar
  name.

## Consequences

- The list is as old as the last import, and someone must repeat the import.
- Written permission and a qualified review are needed before launch.
