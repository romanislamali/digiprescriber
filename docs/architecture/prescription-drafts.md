# Prescription drafts

- **Status:** P1 to P5 approved on 2026-12-31. Drafts and the editor are implemented. Layouts, templates, medicine data and finalizing
  still need their own schema review.
- **Date:** 2026-12-31
- **Schema:** [migration](../../apps/api/prisma/migrations/20261231210000_prescription_drafts/migration.sql)
- **Decision record:** [0008](../decisions/0008-prescription-drafts-and-versions.md)

## Scope

A doctor opens a patient, starts a visit, writes a prescription draft that saves itself, and returns to it
later. Unverified doctors can do all of this.

Not in this step: finalizing, printing, PDF, sharing, the medicine catalogue, layouts, templates, chambers
and attachments. A draft always shows "Draft, not a valid prescription".

## Model

```mermaid
erDiagram
    PATIENT ||--o{ CONSULTATION : "visits"
    MEMBERSHIP ||--o{ CONSULTATION : "responsible doctor"
    CONSULTATION ||--o| PRESCRIPTION : "working copy"
    PRESCRIPTION ||--o{ PRESCRIPTION_VERSION : "later step, never changes"
    PRESCRIPTION_VERSION ||--o{ PRESCRIPTION_ITEM : "later step, never changes"
```

- **Consultation:** which patient, which doctor and when. The database sets the time, and the application
  has no right to change the row. A draft started for the wrong patient is discarded and started again.
- **Prescription:** the working copy. Each save overwrites it, so earlier draft text is not kept.
- **Versions and items (later):** finalizing copies the working copy into tables where the application can
  only insert and read. A correction becomes a new version with a reason. The original stays.

### Why the draft and the final document are separate

With one table and a status column, the application would need the right to update rows that must never
change, and a mistake in one query could alter an issued prescription. With separate tables, the right
does not exist.

### Why medicines are stored as JSON in the draft

Autosave replaces the whole list many times. One row makes each save complete or absent, with one version
check and no right to delete. The API validates each entry; the database only checks that it is a list of at
most 50 and limits its size. Finalized medicines will be ordinary rows, which can be searched and checked.

## Content

| Section                          | Baseline 8.1                             | Form                            |
| -------------------------------- | ---------------------------------------- | ------------------------------- |
| `chief_complaints`               | Chief complaints                         | Free text                       |
| `history`                        | Relevant history                         | Free text                       |
| `examination`                    | Examination and findings                 | Free text, including weight     |
| `diagnosis`                      | Diagnosis or clinical impression         | Free text                       |
| `investigations`                 | Investigation advice                     | Free text                       |
| `medicines`                      | Medication list                          | Ordered list, see below         |
| `advice`                         | Non-medication advice                    | Free text                       |
| `follow_up`                      | Follow-up instructions                   | Free text                       |
| Patient, doctor and visit date   | Identification, visit date and reference | From the linked records         |
| Chamber, reference and signature | Doctor information and approval          | With finalizing, in later steps |

Each medicine has `name`, `genericName`, `strength`, `dosage`, `route`, `frequency`, `duration`,
`quantity`, `instructions` and `notes`. All are free text and may be empty in a draft, because autosave
must accept half-written rows. The interface shows the common fields first.

The doctor types medicine names. There are no suggestions, dose checks or interaction warnings, because no
reviewed medicine source has been chosen, and the interface must not suggest otherwise.

## Rules

| Rule                                                   | Enforced by                                  |
| ------------------------------------------------------ | -------------------------------------------- |
| Drafts stay in their workspace                         | RLS and foreign keys that include the tenant |
| Patient, doctor and visit time never change            | No update right                              |
| Drafts are hidden, never deleted                       | No delete right; `discarded_at`              |
| One prescription per visit                             | Unique constraint                            |
| A stale save is refused                                | `version`, checked in the update itself      |
| Only the responsible doctor can open or change a draft | Service, with tests                          |
| A discarded draft cannot be changed                    | Service, with tests                          |
| New visits cannot be started for archived patients     | Service, with tests                          |
| Drafts cannot be finalized                             | No table, route or button for it exists yet  |

Whether colleagues may read each other's drafts is decided before a second doctor can join a workspace.

## API

| Route                             | Permission           | Purpose                                              |
| --------------------------------- | -------------------- | ---------------------------------------------------- |
| `POST /consultations`             | `prescription.draft` | Starts a visit and its empty draft from a patient ID |
| `GET /patients/:id/prescriptions` | `clinical.read`      | The caller's drafts for one patient, newest first    |
| `GET /prescriptions/:id`          | `clinical.read`      | One draft with its patient                           |
| `PUT /prescriptions/:id`          | `prescription.draft` | Saves all content with the version it was based on   |
| `POST /prescriptions/:id/discard` | `prescription.draft` | Hides the draft, also checked against the version    |

Another workspace's draft, or another doctor's, returns 404. The save route needs a larger request limit
than the default: full Bangla sections can exceed 100 kB.

**Audit.** Starting, listing, opening, saving and discarding are recorded in the same transaction, with
changed section names and never their text. Autosave therefore writes one event per save. The interface
saves about three seconds after typing stops and only if something changed. The volume should be measured
in the pilot.

## Editor

- One page: patient at the top, sections below, medicines as rows usable from the keyboard.
- The status is always visible: "Saving", "Saved" or "Not saved", with a retry.
- Only one save runs at a time. Changes made meanwhile go in the next one.
- If the draft was changed elsewhere, saving stops and the doctor chooses which text to keep. Nothing is
  overwritten silently.
- If the session ends, the text stays in memory while the same doctor signs in again. It is never put in
  browser storage. Text written by somebody else is dropped at sign-in. Closing the tab loses it, after a warning from the browser.
- The patient page lists drafts and offers to continue one before starting another.

## Layouts, templates and medicine data

Requested by the product owner on 2026-12-31. The baseline already lists reusable doctor-approved templates
(11.2), a `prescription_templates` table (7.3) and customizing by plan (12). Each part below gets its own
schema review. None changes the draft tables.

**Layouts** decide how the prescription looks. The [samples](../design/prescription-layouts.html) show six:
classic two columns, chamber first, coloured header, pre-printed pad, one column, and A5. The classic one is
the default: complaints, history, examination, diagnosis and investigations on the left, medicines, advice
and follow-up on the right. A doctor picks one and changes its colour, text size, header text, section
labels and which sections appear. Built-in layouts live in code; the doctor's settings are stored. A
finalized version records the layout it used, so a reprint looks the same.

The arrangement follows common local practice as understood by the team, not an official standard; none was
found. A 2026 [audit at Bangladesh Medical University](https://doi.org/10.3329/bsmmuj.v19i2.90028) checked for
the same clinical sections. It also checked for the patient's address, which we do not collect.

**Content templates** hold text a doctor reuses, such as the medicines and advice they usually give for a
condition. They have the same sections as a draft. Doctors write their own or save one from a draft. Using
one copies its text into the draft for review, and later template changes never alter existing drafts. The
product supplies no clinical content unless a qualified doctor has written and approved it.

**Medicine data** can come from the national terminology server of the Directorate General of Health Services
(DGHS): the [registered drugs](https://fhir.dghs.gov.bd/core/ValueSet-dgda-registered-drugs.html) of the
Directorate General of Drug Administration (DGDA), about 39,000 products with trade name, generic name and
strength, form, company and registration number. Reading it needs no account, but no reuse licence for the
data was found, so written permission is needed before launch, and the data stays out of this repository.
MedEx is not used, because its terms forbid extraction. The list is reviewed before doctors see it, and it
adds no dose advice. Doctors type names until then, and can always do so. A draft keeps the text as written,
so catalogue updates never change a prescription.

**Order of work**

1. Drafts and the editor, arranged like the classic layout.
2. Doctor profile and chamber details, layouts and an on-screen preview marked as a draft.
3. Content templates.
4. Medicine import and search, after the data is reviewed.
5. BMDC verification, finalizing, PDF and printing.

## Finalizing, later

This needs the doctor profile and BMDC verification from
[migration 2](schema-v1/02-doctors-verification-mfa.sql), and its own review. The intended shape:

1. The doctor confirms explicitly after a full preview (R3).
2. The service locks the draft, checks its version, and copies the content, patient details and doctor
   details into a new version.
3. The insert policy requires the version to belong to the caller and `app.is_doctor_verified()` to be
   true, so the database refuses an unverified doctor even if the service has a bug.
4. The version records which verification decision it relied on.

## What was tested

On 2026-12-31 the SQL was applied after the current migrations, together with migration 2, to a disposable
PostgreSQL database with synthetic data. That database has been removed. 32 checks passed, covering
isolation, references across workspaces, missing rights, stale and simultaneous saves, size limits and
discarding. One check switched RLS off to confirm that the test would notice a leak.

The implementation has its own API, editor and browser tests.

**Not tested:** the finalizing design above, performance with realistic data, and use by a doctor.

## Approved decisions

| #   | Proposal                                                                                           |
| --- | -------------------------------------------------------------------------------------------------- |
| P1  | A changeable draft, with finalized versions later stored in separate tables that cannot be changed |
| P2  | Eight sections as free text, except medicines, arranged like a common Bangladeshi prescription     |
| P3  | Doctors type medicines by hand until reviewed data with a known source is available                |
| P4  | Discarded drafts are hidden and kept, not deleted, until a retention policy exists                 |
| P5  | Only the responsible doctor can open a draft                                                       |

## To check with a practising doctor

- Are these the right sections and order, and which differ by specialty?
- Should weight, blood pressure or temperature have their own fields?
- Which medicine fields are used in practice, and how are frequencies written?
- Does anyone enter visits after the day they happened? This design does not allow another date.
- Is more than one prescription ever written in one visit?
