# 0008. Separate prescription drafts from finalized versions

- Status: Accepted by the product owner on 2026-12-31
- Date: 2026-12-31

## Context

Drafts change every few seconds. A finalized prescription must never change, and corrections must keep the
original. Finalizing waits for doctor verification, but drafts are allowed before it.

## Decision

- A consultation records the patient, doctor and time, and cannot be changed.
- Each consultation has one prescription row, the working copy that autosave overwrites.
- Finalizing will copy it into separate version and item tables. The application can insert and read them,
  but has no right to update or delete.
- Draft medicines are one JSON list. Finalized medicines will be rows.
- Drafts are discarded by hiding them, never deleted.

Details: [prescription drafts](../architecture/prescription-drafts.md).

## Alternatives

- **One table with a status column:** fewer tables, but the application keeps the right to change rows that
  must not change.
- **Draft medicines as rows:** checked by the database, but every autosave must delete, insert and reorder
  several rows.
- **A new version for every autosave:** keeps all history, but stores a lot of unfinished clinical text.

## Consequences

- Content is copied when finalizing, so that step needs careful tests.
- Overwritten draft text cannot be recovered.
- The database does not check the fields inside draft medicines. The API must.
