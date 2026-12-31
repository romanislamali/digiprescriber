# Medicine catalogue and search

- **Status:** M1 to M5 approved on 2026-12-31. Search and import are implemented. The permission and the
  qualified review are still missing.
- **Date:** 2026-12-31
- **Schema:** [migration](../../apps/api/prisma/migrations/20261231220000_medicine_catalogue/migration.sql)
- **Decision record:** [0009](../decisions/0009-medicine-catalogue.md)

## Purpose

While writing a draft, a doctor types part of a brand or generic name, picks a product, and its name,
generic name, strength and form are filled in. The doctor writes everything else. The catalogue helps with
spelling and speed. It gives no advice about dose, interactions, price or availability.

## Source

The [registered drugs](https://fhir.dghs.gov.bd/core/ValueSet-dgda-registered-drugs.html) of the
Directorate General of Drug Administration (DGDA), published by the Directorate General of Health Services
(DGHS). 39,195 records were downloaded on 2026-12-31. What the data shows:

- **Age.** Every record was last updated on 2026-03-27. Newer products are missing, and a registered product
  may no longer be sold.
- **Mixed content.** It includes raw materials and animal medicines, without a marker for the latter.
- **Shared names.** 763 brand names cover more than one generic name, so a brand name alone is not enough.
- **Defects.** 5 records have no name, 144 groups are exact repeats, and 210 registration numbers are marked
  truncated, malformed or non-standard. 159 names have exactly 30 characters and may be cut off.
- **English only.** Typing a name in Bangla finds nothing.

**Permission.** No licence to reuse the data was found. Written permission from DGDA or DGHS is needed before
launch. Until then the file stays on the development machine, outside version control.

## What doctors can find

Every record is imported, but some are hidden with a reason, so a wrong rule can be found and corrected.

| Reason               | Rule                                                                      | Records |
| -------------------- | ------------------------------------------------------------------------- | ------- |
| `RAW_MATERIAL`       | Marked as an ingredient or raw material                                   | 86      |
| `INCOMPLETE`         | No name or no strength                                                    | 5       |
| `VETERINARY`         | "Vet" as a word, a name ending in "vet" (not creams), or the form "Bolus" | 892     |
| `DUPLICATE`          | Same name, generic, strength, form and company as another                 | 143     |
| `NOT_IN_LATEST_LIST` | Missing from a later import                                               | 0       |
| `REVIEWER`           | Hidden by the reviewer                                                    | 0       |
| Not hidden           |                                                                           | 38,069  |

**These rules are not enough.** Some animal medicines have ordinary names, and only a qualified person can
tell. A doctor or pharmacist must review the list before real use. Until an import has a reviewer's name and
date, the search shows "This list has not been reviewed yet".

## Search

- Two characters or more, after a short pause in typing. At most 20 results, with a hint to type more.
- Every typed word must start a word in the name, generic, strength or form: "napa 500", "napa syr".
- Order: exact name, then the same first word, then names that start with the text, then the rest, and
  alphabetical within each group. In a first trial "napa" listed Napache (naproxen) above Napa (paracetamol);
  this order fixes that. No company is ever placed higher.
- **No guessing.** A misspelt name finds nothing, instead of offering a similar name that may be a different
  medicine.
- Each result shows the name, strength, form, generic name and company.
- Nothing is selected in advance. Enter picks a result only after the arrow keys have moved to it.
- Typing a name by hand always works, also when search fails or finds nothing.

Terms are sent in the request body and not logged. Searching shows no patient data, so it is not recorded in
the audit log. Any signed-in user may search.

In the trial, on one development machine with ten connections searching at once, half of the searches took
under 18 ms and 95% under 27 ms, by scanning the whole table. No search service or extra index is needed at
this size.

## Database

- A separate `catalogue` schema. Every table in `app` keeps belonging to a tenant, without exceptions.
- `digi_app` can only read it. `digi_auth` and `digi_platform` have no access.
- `CatalogueDatabase` in the API is the only way to it, next to the tenant gateway.
- The approved list of grants in the catalogue test is extended to this schema.

## Changes to drafts

Each medicine gets two more fields. Existing drafts read them as empty.

- `form`, such as "Tablet", filled in or typed.
- `catalogueId`, the product that was picked. It is cleared when the doctor changes the name, generic name,
  strength or form, so it never points to a different medicine than the text. Changing the name also clears the
  other three, so the details of one product never stay next to the name of another. The API stores the
  reference without checking it; finalizing must.

The text is what counts. Later imports never change a draft.

## Importing

1. `medicines:fetch` downloads the list, one page at a time, into the ignored `data` folder.
2. `medicines:import` checks the file and shows how many records would be added, changed and hidden. It writes
   only with `--apply`, in one transaction, as the migration login.
3. It stops if the file is incomplete, or if more than 10% of the products would disappear.
4. Reviewer decisions are kept in later imports.

The first version records a review through a script. A screen for it can come with the platform staff
screens.

## What was tested

On 2026-12-31 the SQL and the full list were loaded into a disposable database, since removed. Loading took
1.3 seconds and 13 MB. Searches gave the results described above. The API login could not insert, change,
delete or truncate, and the identity login could not read.

The implementation has its own API, import, search field and browser tests, with made-up products.

**Not tested:** whether the source data is correct.

## Approved decisions

| #   | Proposal                                                                               |
| --- | -------------------------------------------------------------------------------------- |
| M1  | Use the DGDA list from DGHS in development now, and before launch only with permission |
| M2  | Hide records by the rules above, and show "not reviewed" until a qualified review      |
| M3  | Never suggest similar names for a misspelt one                                         |
| M4  | Fill in only name, generic name, strength and form, never dose, frequency or duration  |
| M5  | Show the company, but never favour one                                                 |
