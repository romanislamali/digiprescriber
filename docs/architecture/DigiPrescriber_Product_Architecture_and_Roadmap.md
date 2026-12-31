# DigiPrescriber
## Product Vision, System Architecture, Technology Stack, and Product Roadmap

**Document type:** Product and Engineering Architecture Brief  
**Product:** DigiPrescriber  
**Initial market:** Bangladesh  
**Initial product:** Digital Prescription and Doctor Practice Management SaaS  
**Architecture direction:** Modular Monolith, Multi-Tenant SaaS  
**Document status:** Initial engineering baseline — validate assumptions before production use

---

# 1. Executive Summary

DigiPrescriber is a Bangladesh-first, globally extensible Healthcare Technology platform. Its first product will help individual doctors create, manage, store, and share digital prescriptions while managing their patients and day-to-day chamber workflows.

The long-term vision is to build a connected healthcare ecosystem covering:

- Doctors and independent medical practitioners
- Patients
- Clinics and chambers
- Diagnostic centers and laboratories
- Pharmacies
- Hospitals and other healthcare providers

The first release must remain deliberately focused. Build a secure, reliable Doctor SaaS MVP before expanding into the wider ecosystem.

DigiPrescriber must be designed as a multi-tenant SaaS from the beginning. Individual doctors and clinics must have isolated workspaces, data access, users, settings, and subscription entitlements.

## 1.1 Product positioning

**Product category:** Digital Prescription and Doctor Practice Management Software  
**Primary users:** Individual doctors  
**Secondary initial users:** Clinic staff and clinic administrators  
**Initial geography:** Bangladesh  
**Business model:** Subscription-based SaaS (B2B, with future B2B2C capabilities)

Suggested product tagline:

> Smarter Prescriptions. Better Practice.

This tagline is provisional and can be changed during branding work.

## 1.2 Product principles

1. Doctor-first: solve real problems in a doctor's daily workflow.
2. Patient safety first: software must support, not replace, professional medical judgment.
3. Privacy by design: patient data must be protected at every layer.
4. Secure multi-tenancy: tenant boundaries must be enforced on the backend and database layers.
5. Modular architecture: keep modules independently understandable without starting with microservices.
6. Interoperability: design for future standards-based integrations.
7. Progressive delivery: validate with real doctors before building an entire healthcare ecosystem.
8. Maintainability: favor clear, testable code over premature complexity.
9. Localization: support Bangladesh-specific workflows while keeping the system internationally extensible.
10. Human accountability: a licensed doctor must review and approve every prescription.

---

# 2. Product Scope and Phased Vision

## 2.1 Phase 1 — Doctor SaaS MVP

The first release should focus on individual doctors and their chambers.

### MVP modules

- Authentication and account management
- Doctor profile and professional information
- Doctor verification workflow, including BMDC registration details
- Tenant/workspace management
- Patient registration and patient directory
- Patient medical and visit history
- Digital prescription editor
- Medicine catalog and medicine search
- Prescription preview, PDF generation, printing, and secure sharing
- Prescription history and version tracking
- Basic dashboard
- Subscription plan foundations
- Platform administration
- Audit logging and security controls

### Initial workflow

1. A doctor registers and verifies their account.
2. The platform creates or assigns a tenant/workspace.
3. The doctor completes their professional profile and chamber details.
4. The doctor registers or searches for a patient.
5. The doctor records the consultation and clinical notes.
6. The doctor prepares a prescription using the prescription editor.
7. The doctor reviews and explicitly approves/signs the prescription.
8. The system generates a printable/downloadable prescription.
9. The prescription is stored in the patient's history under the relevant doctor/tenant.
10. The doctor can later review the record, subject to authorization and audit logging.

## 2.2 Phase 2 — Doctor Practice Management

After the MVP has been validated:

- Multiple chambers per doctor
- Appointment and serial management
- Follow-up reminders
- Chamber schedules and availability
- Staff accounts and role-based permissions
- Patient visit management
- Basic financial and consultation reports
- SMS/email notifications, subject to consent and provider integration
- Improved patient-facing prescription access

## 2.3 Phase 3 — Patient Platform

Build patient capabilities without weakening provider-to-provider privacy boundaries.

- Patient account and identity management
- Patient-accessible prescription history
- Secure prescription sharing
- Appointment requests and booking
- Follow-up reminders
- Patient-controlled sharing and consent
- Patient profile and basic health record
- Access and sharing history

A patient may visit multiple doctors or clinics. Do not assume that a patient belongs to only one tenant. Patient identity and provider-specific records must be modeled separately.

## 2.4 Phase 4 — Diagnostic Integration

- Diagnostic center onboarding
- Test catalog and service catalog
- Digital test requests/referrals, where legally and clinically appropriate
- Diagnostic report delivery
- Patient-authorized report sharing
- Integration APIs and partner workflows
- Lab information system integrations where feasible

## 2.5 Phase 5 — Pharmacy Integration

- Pharmacy onboarding
- Pharmacy catalog and availability
- Prescription verification workflows
- Patient-authorized prescription sharing
- Order and fulfillment integrations, subject to applicable law
- Pharmacy-side business tools
- Secure partner APIs

Do not enable unrestricted medicine ordering or automated dispensing based solely on unverified data. Prescription validity and pharmacy obligations must be considered.

## 2.6 Phase 6 — Clinic and Hospital Solutions

- Clinic and hospital workspaces
- Multiple doctors and departments
- Staff, receptionist, and administrator roles
- Appointment and queue management
- Electronic medical record capabilities
- Billing and reporting integrations
- Diagnostic and pharmacy integrations
- Organization-level analytics
- Interoperability with external healthcare systems

## 2.7 AI capabilities — gradual introduction

AI must be introduced as an assistive feature, not as an autonomous clinician.

Potential capabilities:

- Convert doctor-dictated notes into structured draft consultation notes
- Improve formatting and readability of clinical documentation
- Suggest completion of missing non-diagnostic fields
- Search medicine catalogs using natural language
- Summarize a patient's authorized historical records
- Translate or explain administrative instructions
- Help doctors draft patient-friendly advice

Safety requirements:

- AI output is always a draft until reviewed by the doctor.
- The doctor must explicitly approve the final prescription.
- AI must not independently diagnose, prescribe, change dosage, or discontinue medication.
- Clearly label AI-generated or AI-assisted content.
- Preserve the original input and relevant edit history.
- Record model/provider, prompt/template version, and approval metadata where appropriate.
- Do not send identifiable patient data to third-party AI providers unless the data-sharing basis, consent/legal basis, contractual safeguards, retention behavior, and security have been reviewed.
- Provide a safe fallback when AI services are unavailable.
- Do not make AI a dependency for core prescription creation.

---

# 3. Users, Roles, and Access Control

Use role-based access control (RBAC), with permissions scoped to a tenant and, where needed, to a specific patient or record.

## 3.1 Initial roles

### Platform-level roles

- `PLATFORM_SUPER_ADMIN`: platform-wide administration; highly restricted and audited.
- `PLATFORM_SUPPORT`: limited support operations; no default access to clinical content.
- `PLATFORM_BILLING_ADMIN`: platform subscription and billing operations.

### Tenant-level roles

- `TENANT_OWNER`: owns the doctor or clinic workspace.
- `DOCTOR`: creates and approves clinical records and prescriptions.
- `CLINIC_ADMIN`: manages clinic settings, users, and operational workflows.
- `RECEPTIONIST`: manages patient registration and appointments, with no default permission to edit clinical notes or prescriptions.
- `ASSISTANT`: limited doctor-authorized operational access.
- `BILLING_STAFF`: billing-related access only, if introduced.

The first MVP may initially support only `DOCTOR` and platform administration, but the permission model should be extensible.

## 3.2 Authorization rules

- Every tenant-owned resource must be checked against the authenticated user's tenant membership.
- Never trust a `tenant_id`, `doctor_id`, `patient_id`, or role sent by the frontend without server-side authorization.
- A user may belong to more than one tenant in future.
- A patient may have records associated with multiple doctors/tenants.
- A doctor must not automatically see another doctor's records merely because the same patient exists in both workspaces.
- Patient-level sharing must require a valid authorization/consent workflow.
- Platform support access to clinical data must be exceptional, purpose-limited, time-limited where feasible, and audited.
- Apply least privilege by default.

---

# 4. Recommended Technology Stack

Use TypeScript across frontend and backend to reduce context switching and improve type consistency.

## 4.1 Frontend

- **React**
- **TypeScript**
- **Vite**
- **Tailwind CSS**
- **React Router** for routing
- **TanStack Query** for server-state management
- **React Hook Form** for forms
- **Zod** for client-side schema validation
- A consistent accessible component system (for example, shadcn/ui built on Radix UI)
- A suitable rich-text or structured clinical-note editor, selected after a proof of concept

Frontend requirements:

- Responsive web application, desktop-first for doctor workflows but usable on tablets and phones.
- Bangla and English localization support.
- Accessible form controls and keyboard-friendly prescription entry.
- Do not store sensitive patient information in local storage.
- Do not treat frontend validation as a security boundary.
- Handle expired sessions and authorization failures safely.
- Avoid putting patient data in URLs, analytics events, or browser logs.

## 4.2 Backend

- **Node.js LTS**
- **NestJS**
- **TypeScript**
- **REST API**
- **Prisma ORM**
- **PostgreSQL**

NestJS is recommended for its modular structure, dependency injection, guards, validation patterns, and maintainability. Use Express directly only if there is a strong project-specific reason.

Backend requirements:

- Modular Monolith architecture.
- DTO validation at API boundaries.
- Centralized error handling.
- Authentication and authorization guards.
- Tenant context resolution and enforcement.
- Service-layer business logic.
- Database transactions for multi-step clinical operations.
- Structured logging with sensitive-data redaction.
- API versioning strategy.
- OpenAPI/Swagger documentation for internal and partner APIs.

## 4.3 Database

- **PostgreSQL** as the primary relational database.
- **Prisma** as the ORM and migration tool.

PostgreSQL should be the source of truth for users, tenants, patients, consultations, prescriptions, medicines, subscriptions, and audit records.

Use Redis only when there is a demonstrated need for caching, rate limiting, distributed locks, or background job coordination. Do not introduce Redis just for architectural fashion.

## 4.4 Authentication and security libraries

Select actively maintained libraries compatible with the chosen Node.js and NestJS versions.

- Password hashing: Argon2id.
- Short-lived access tokens and securely managed refresh-token rotation.
- Secure, HttpOnly, SameSite cookies for browser sessions where appropriate.
- CSRF protection when cookie-based authentication is used.
- Rate limiting on authentication and sensitive endpoints.
- Email verification and password-reset tokens with short expiry and single-use behavior.
- Optional MFA for privileged accounts and later doctor accounts.
- Session/device management and revocation.

Do not invent cryptography. Use established libraries and platform primitives.

## 4.5 File and document storage

- S3-compatible object storage for generated documents and uploaded files.
- Private buckets by default.
- Short-lived signed URLs for authorized downloads.
- File type and size validation.
- Malware scanning where uploads create a meaningful risk.
- Encryption in transit and at rest, using provider-supported controls.

Avoid storing large binary files directly in PostgreSQL unless a specific requirement justifies it.

## 4.6 PDF generation

Generate prescriptions from a controlled HTML/CSS template using a server-side PDF renderer (for example, Playwright/Chromium or another maintained renderer selected after a deployment proof of concept).

Requirements:

- Consistent print layout and page breaks.
- Doctor and chamber details.
- Patient and consultation details.
- Structured clinical sections.
- Prescription issue date and a unique reference.
- Doctor approval/signature representation, only where legally and operationally appropriate.
- Bangla and English font support.
- Preview before finalization.
- A generated PDF must correspond to a specific immutable prescription version.

## 4.7 Background jobs and notifications

Introduce a queue only when needed.

Potential future stack:

- Redis
- BullMQ
- Email provider
- SMS gateway provider in Bangladesh
- Scheduled jobs for reminders and subscription events

Background jobs must be retry-safe and idempotent. Do not send duplicate reminders or billing events after retries.

## 4.8 DevOps and deployment

Initial deployment:

- Docker and Docker Compose for local development and repeatable environments.
- Linux VPS or reputable cloud hosting for early deployment.
- Nginx or a managed reverse proxy.
- HTTPS everywhere.
- Separate development, staging, and production environments.
- Automated database backups and tested restore procedures.
- CI pipeline for linting, type checks, tests, and build verification.
- Centralized application logs and error monitoring.

Potential tools:

- GitHub Actions for CI/CD.
- Sentry or equivalent for error monitoring.
- Uptime monitoring.
- Managed object storage for files and backups.

Do not rely on a single VPS disk as the only copy of patient data.

---

# 5. High-Level System Architecture

Use a **Modular Monolith** with clear module boundaries. Deploy the backend as one application initially. Do not start with microservices.

```mermaid
flowchart TB
    Doctor[Doctor / Clinic Staff] --> Web[React Web Application]
    Patient[Patient - Future] --> Web
    Web --> API[NestJS REST API]

    API --> Auth[Identity and Access Module]
    API --> Tenant[Tenant and Membership Module]
    API --> DoctorMod[Doctor and Chamber Module]
    API --> PatientMod[Patient Module]
    API --> Encounter[Consultation Module]
    API --> Prescription[Prescription Module]
    API --> Medicine[Medicine Catalog Module]
    API --> Appointment[Appointment Module - Later]
    API --> AI[AI Assistance Module - Later]
    API --> Subscription[Subscription and Billing Module]
    API --> Audit[Audit and Compliance Module]
    API --> Notification[Notification Module - Later]

    Auth --> DB[(PostgreSQL)]
    Tenant --> DB
    DoctorMod --> DB
    PatientMod --> DB
    Encounter --> DB
    Prescription --> DB
    Medicine --> DB
    Appointment --> DB
    Subscription --> DB
    Audit --> DB

    Prescription --> PDF[PDF Renderer]
    PDF --> Storage[Private Object Storage]
    Notification --> Queue[Job Queue - Later]
    Queue --> Providers[Email / SMS Providers]
    AI --> AIProvider[Approved AI Provider - Optional]
```

## 5.1 Architectural rules

- Modules own their business logic and expose clear interfaces.
- Avoid circular module dependencies.
- Do not let controllers contain business logic.
- Do not let frontend components access the database or bypass APIs.
- Keep external provider integrations behind adapters.
- Keep core prescription workflows functional if AI, SMS, or external integrations are unavailable.
- Use database transactions for related clinical writes.
- Use events or an outbox pattern when reliable asynchronous integration becomes necessary.
- Extract a module into a separate service only when scale, team ownership, deployment independence, or reliability requirements justify the cost.

---

# 6. Multi-Tenant Architecture

Multi-tenancy is a foundational requirement, not a later enhancement.

## 6.1 Initial model

Use a shared PostgreSQL database and shared schema, with tenant ownership represented explicitly.

Core concepts:

- `User`: authentication identity.
- `Tenant`: a doctor workspace or clinic organization.
- `TenantMembership`: relationship between a user and a tenant, including role and status.
- `DoctorProfile`: professional profile associated with a user and/or tenant as appropriate.
- `Patient`: patient identity, not inherently owned by one doctor.
- `PatientTenantLink` or an equivalent access/relationship entity: represents the tenant's relationship with a patient.
- `Consultation`: a visit/encounter in a tenant and under a responsible doctor.
- `Prescription`: a versioned clinical document associated with a consultation and tenant.

For the MVP, a doctor may have one tenant. Still, avoid assumptions that prevent one user from joining multiple tenants later.

## 6.2 Tenant isolation requirements

- Resolve tenant context from the authenticated session and validated membership.
- Verify tenant membership for every tenant-scoped request.
- Include `tenant_id` in tenant-owned records.
- Use composite foreign keys or equivalent constraints where useful to prevent cross-tenant references.
- Consider PostgreSQL Row-Level Security (RLS) as an additional defense-in-depth layer.
- If using RLS with connection pooling, set tenant context safely within each transaction and ensure context cannot leak between pooled connections.
- Never depend on a frontend-supplied tenant ID as the sole isolation mechanism.
- Test cross-tenant access attempts explicitly.
- Ensure background jobs also establish and enforce tenant context.
- Ensure exports, PDF generation, search, reports, and file downloads enforce the same tenant rules.

## 6.3 Patient identity and privacy

A patient may receive care from multiple doctors or clinics.

Therefore:

- Do not make a patient record globally visible to every tenant.
- Separate patient identity from provider-specific clinical records.
- A tenant may maintain its own patient relationship and local patient metadata.
- Cross-provider sharing must be explicit, scoped, revocable where appropriate, and auditable.
- Do not merge two patient identities automatically based only on a matching name or phone number.
- Define a safe duplicate-detection and reconciliation workflow.
- Minimize the personal data collected at registration.

---

# 7. Core Domain Model

The following is a conceptual starting point, not a final database schema. Refine it through domain modeling and migrations.

## 7.1 Identity and tenancy

- `users`
- `user_sessions` or `refresh_tokens`
- `tenants`
- `tenant_memberships`
- `roles`
- `permissions` (if using a data-driven permission model)
- `doctor_profiles`
- `doctor_verification_records`
- `chambers`

## 7.2 Patient and clinical records

- `patients`
- `patient_tenant_links`
- `patient_contacts` (only if needed)
- `consultations` or `encounters`
- `clinical_notes`
- `diagnoses`
- `investigation_orders`
- `attachments`
- `patient_consents`
- `patient_access_grants`

## 7.3 Prescriptions

- `prescriptions`
- `prescription_versions`
- `prescription_items`
- `prescription_templates`
- `prescription_share_links`
- `prescription_access_logs`

A prescription item may need:

- Medicine catalog reference, if available
- Display name
- Generic name
- Strength
- Dosage
- Route
- Frequency
- Duration
- Quantity
- Timing/instructions
- Additional notes

Do not assume every medicine can be represented by a single fixed dosage pattern. Support free-text clinical instructions with validation and clear display.

## 7.4 Medicine catalog

Potential entities:

- `medicines`
- `generic_names`
- `brands`
- `dosage_forms`
- `strengths`
- `manufacturers`
- `medicine_catalog_sources`
- `medicine_catalog_update_logs`

Medicine data must have a documented source, update process, and review process. Do not treat scraped or user-entered medicine data as clinically verified.

## 7.5 Commercial and platform operations

- `subscription_plans`
- `tenant_subscriptions`
- `payments`
- `invoices`
- `platform_settings`
- `support_cases` (future)
- `audit_logs`
- `notification_preferences`
- `notification_events`

Use decimal-safe representations for money. Never use floating-point arithmetic for financial amounts.

---

# 8. Prescription Domain and Clinical Workflow

The prescription editor is the most important part of the initial product.

## 8.1 Suggested prescription sections

1. Doctor and chamber information
2. Patient identification and demographic details
3. Visit date and reference
4. Chief complaints
5. Relevant history
6. Examination/findings
7. Diagnosis or clinical impression
8. Investigation advice
9. Medication list
10. Non-medication advice
11. Follow-up instructions
12. Doctor approval/signature

The exact sections should be validated with practicing doctors and may vary by specialty.

## 8.2 Prescription lifecycle

Suggested states:

- `DRAFT`
- `PENDING_REVIEW` (only if a workflow needs it)
- `FINALIZED`
- `VOIDED` or `CANCELLED` with a reason

Do not silently overwrite a finalized prescription.

When a correction is necessary:

- Preserve the original version.
- Create a new version or an amendment.
- Record who made the change, when, and why.
- Make the current valid version clear.
- Keep the historical version available to authorized users.
- Ensure a downloaded PDF identifies the version it represents.

## 8.3 Doctor approval

- Only an authorized doctor may finalize their prescription.
- The doctor must review all AI-assisted or prefilled content.
- The system must clearly distinguish a draft from a finalized prescription.
- Do not represent a typed name or image as a legally valid digital signature unless the legal and technical requirements have been confirmed.
- Verify professional registration through an appropriate process before representing a doctor as verified.

---

# 9. API Design Principles

Use REST APIs with a consistent version prefix, for example `/api/v1`.

Potential initial resource groups:

```text
/api/v1/auth
/api/v1/users/me
/api/v1/tenants
/api/v1/tenant-memberships
/api/v1/doctors
/api/v1/chambers
/api/v1/patients
/api/v1/consultations
/api/v1/prescriptions
/api/v1/medicines
/api/v1/subscriptions
/api/v1/admin
```

API design rules:

- Use DTOs and server-side validation.
- Use consistent pagination, filtering, and sorting.
- Return predictable error structures.
- Do not expose internal database models directly.
- Avoid leaking whether a sensitive resource exists when the caller is unauthorized.
- Use idempotency keys for payment or other retry-sensitive operations.
- Apply rate limits to login, OTP, sharing, and other sensitive endpoints.
- Use OpenAPI to document request and response contracts.
- Avoid putting patient names, phone numbers, diagnoses, or other sensitive data in URLs.

---

# 10. Security, Privacy, and Compliance

Healthcare data is sensitive. Security and privacy must be designed into the product from the first migration.

## 10.1 Minimum security baseline

- HTTPS for every environment that handles real data.
- Argon2id password hashing.
- Secure session and refresh-token lifecycle.
- MFA for privileged accounts; consider doctor MFA.
- RBAC and tenant-scoped authorization.
- Server-side input validation.
- Output encoding and protection against common web vulnerabilities.
- CSRF protection where applicable.
- Rate limiting and abuse detection.
- Secure secret management; never commit secrets.
- Encryption at rest and in transit.
- Database least-privilege accounts.
- Private object storage.
- Short-lived, scoped file-sharing links.
- Audit logs for access to and changes in clinical records.
- Backup encryption and restore testing.
- Dependency and container vulnerability scanning.
- Security review before public launch.

## 10.2 Audit logging

Audit events should cover, where appropriate:

- Authentication and session events
- Failed access attempts
- Patient record access
- Consultation creation and changes
- Prescription creation, finalization, amendment, and voiding
- PDF generation and download
- Patient sharing/consent changes
- Tenant membership and role changes
- Platform administrator actions
- Export and bulk access operations

Audit logs should be tamper-resistant to the extent practical, access-controlled, and retained according to an approved retention policy. Do not place unnecessary clinical details or passwords/tokens in logs.

## 10.3 Secure prescription sharing

If sharing is introduced:

- Use cryptographically strong, unguessable tokens.
- Store only a hash of the token where practical.
- Support expiry and revocation.
- Scope the token to one specific resource and action.
- Avoid exposing patient details in the URL.
- Consider an additional verification step.
- Log access.
- Prevent search engine indexing.
- Do not use predictable sequential IDs as public access tokens.

## 10.4 Bangladesh regulatory review

Before production use with real patient data, obtain qualified local legal and healthcare-compliance advice. Review current requirements and applicable guidance, including:

- Bangladesh Medical and Dental Council (BMDC) professional and telemedicine guidance.
- Directorate General of Health Services (DGHS) digital health policies and architecture.
- Applicable Bangladesh privacy, cybersecurity, consumer, electronic records, and data-protection requirements.
- Requirements for professional registration verification and clinical responsibility.
- Rules affecting electronic prescriptions, telemedicine, medicine ordering, diagnostic referrals, and data sharing.

Do not assume that this document is legal advice or that a technical implementation alone establishes compliance. Re-check current laws and regulator guidance before launch.

---

# 11. UX and Product Design Requirements

The product must be designed around the doctor's real consultation workflow.

## 11.1 Doctor dashboard

Potential dashboard information:

- Today's appointments/consultations
- Recent patients
- Recently created prescriptions
- Quick patient search
- Quick create prescription
- Chamber selector, if multiple chambers exist
- Subscription status and usage, where relevant

Avoid clutter and unnecessary charts in the first release.

## 11.2 Prescription editor

Prioritize:

- Fast patient lookup and registration
- Minimal clicks and keyboard-friendly navigation
- Clear clinical sections
- Fast medicine search
- Reusable doctor-approved templates
- Autosave for drafts, with clear save status
- Explicit finalization
- Print preview
- Reliable PDF layout
- Bangla and English text support
- Clear warnings for missing or unusual data without making unsupported clinical judgments

## 11.3 Localization

- Support Bangla and English.
- Store timestamps consistently (UTC recommended) and display them in the user's configured timezone.
- Use appropriate Bangladesh date/number display conventions where requested.
- Ensure PDFs render Bangla fonts correctly.
- Keep medicine catalog terminology consistent and clinically reviewed.

---

# 12. Subscription and Business Model

The initial model is subscription-based for doctors, with clinic plans later.

Possible early plan structure (hypotheses to validate, not final pricing):

- Free: limited usage for trial/onboarding.
- Starter: core digital prescription and patient management.
- Professional: higher usage, templates, multiple chambers, and enhanced tools.
- Clinic: multiple doctors and staff accounts.
- Enterprise: custom deployment/integrations and contractual requirements.

Potential future revenue streams:

- Doctor subscriptions
- Clinic and hospital subscriptions
- Pharmacy and diagnostic partner subscriptions
- SMS/notification bundles
- Custom branding
- API and integration services
- Optional premium workflow features

Do not lock pricing until doctor interviews and pilot feedback establish willingness to pay. Avoid monetization that creates incentives for inappropriate prescribing or patient steering.

Payment gateway integration can be added after the core product and subscription rules are stable. Use a provider adapter so the payment provider can be changed.

---

# 13. Testing Strategy

Healthcare software requires more than happy-path testing.

## 13.1 Unit tests

Test:

- Domain services
- Prescription state transitions
- Permission checks
- Tenant context rules
- Validation rules
- Subscription entitlements
- Medicine search normalization

## 13.2 Integration tests

Test:

- API/database interactions
- Authentication and refresh-token rotation
- Tenant-scoped queries
- Prescription creation and finalization
- Versioning and amendments
- PDF generation
- File access authorization
- Payment webhooks when introduced

## 13.3 End-to-end tests

Test critical workflows:

1. Doctor registration and login.
2. Doctor profile completion.
3. Patient registration.
4. Consultation creation.
5. Prescription drafting.
6. Prescription finalization.
7. PDF preview and download.
8. Prescription history.
9. Unauthorized access denial.
10. Cross-tenant isolation.

## 13.4 Security and privacy tests

Explicitly test:

- Doctor A cannot access Doctor B's patients or prescriptions.
- A user cannot change their role through request manipulation.
- A user cannot substitute another tenant ID to access data.
- Expired or revoked share links cannot be used.
- Unauthorized users cannot download private PDFs.
- Refresh tokens cannot be reused after rotation/revocation.
- Sensitive values are not written to logs.
- Search, exports, and background jobs preserve tenant isolation.

Use synthetic or de-identified data during development and testing. Do not use real patient records in development environments unless there is an approved, protected process.

---

# 14. Repository and Code Organization

A monorepo is recommended initially for easier coordination and shared contracts.

Suggested structure:

```text
digiprescriber/
├── apps/
│   ├── web/                    # React + Vite frontend
│   └── api/                    # NestJS backend
├── packages/
│   ├── shared-types/           # Safe shared types/contracts
│   ├── validation/             # Shared non-sensitive schemas
│   └── config/                 # Shared tooling configuration
├── docs/
│   ├── product/
│   ├── architecture/
│   ├── api/
│   ├── security/
│   └── decisions/
├── infrastructure/
│   ├── docker/
│   └── deployment/
├── scripts/
├── .github/
│   └── workflows/
├── .env.example
├── .gitignore
├── README.md
└── package.json
```

This is a suggested structure, not a requirement to create every directory immediately. Keep the implementation small and evolve it as real modules are built.

Backend module example:

```text
apps/api/src/
├── main.ts
├── app.module.ts
├── common/
│   ├── guards/
│   ├── decorators/
│   ├── filters/
│   ├── interceptors/
│   ├── pipes/
│   └── utilities/
├── config/
├── database/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── tenants/
│   ├── memberships/
│   ├── doctors/
│   ├── chambers/
│   ├── patients/
│   ├── consultations/
│   ├── prescriptions/
│   ├── medicines/
│   ├── subscriptions/
│   ├── audit/
│   └── admin/
└── health/
```

Frontend feature example:

```text
apps/web/src/
├── app/
├── routes/
├── components/
├── features/
│   ├── auth/
│   ├── dashboard/
│   ├── doctor-profile/
│   ├── patients/
│   ├── consultations/
│   ├── prescriptions/
│   ├── medicines/
│   └── settings/
├── lib/
├── hooks/
├── services/
├── types/
└── i18n/
```

---

# 15. Development Roadmap

The schedule below is an initial planning estimate for a small team. Adjust it based on doctor feedback, security work, and implementation complexity.

## Milestone 0 — Discovery and Product Validation

- Interview 20–30 doctors if feasible.
- Observe current prescription workflows.
- Identify pain points and specialty-specific needs.
- Review local competitors and pricing.
- Validate willingness to use and pay.
- Collect feedback on prescription layout.
- Confirm required professional and legal workflows.
- Create user journeys and initial wireframes.

**Exit criteria:** A validated MVP scope and a doctor-reviewed prescription prototype.

## Milestone 1 — Engineering Foundation

- Repository and development environment.
- CI checks and code quality tooling.
- PostgreSQL and Prisma setup.
- Initial schema and migration workflow.
- Authentication and session management.
- Tenant and membership foundation.
- RBAC and tenant authorization.
- Audit logging foundation.
- Basic frontend shell and navigation.

**Exit criteria:** A user can authenticate and access only their authorized tenant workspace.

## Milestone 2 — Doctor and Patient Management

- Doctor profile.
- Professional registration details and verification status.
- Chamber profile.
- Patient registration and search.
- Patient-to-tenant relationship.
- Patient history view.
- Permission tests.

**Exit criteria:** A doctor can safely manage their own patient directory.

## Milestone 3 — Prescription MVP

- Consultation workflow.
- Prescription editor.
- Medicine catalog foundation.
- Prescription templates.
- Draft and finalization states.
- Prescription version history.
- PDF rendering and printing.
- Secure prescription access.

**Exit criteria:** A doctor can create, review, finalize, retrieve, and print a prescription with version integrity.

## Milestone 4 — Private Pilot

- Deploy staging/production-like pilot environment.
- Onboard 10–15 doctors.
- Train pilot users.
- Collect usability feedback.
- Test with synthetic data first; use real patient data only after compliance and security approval.
- Fix critical bugs.
- Review backup and restore procedures.
- Complete security and privacy review.

**Exit criteria:** Pilot doctors can complete their routine workflow reliably, and critical security issues are resolved.

## Milestone 5 — Commercial MVP

- Subscription plans and entitlements.
- Payment gateway integration.
- Admin operations.
- Onboarding and help content.
- Monitoring and incident procedures.
- Terms, privacy notice, and support process reviewed by qualified professionals.
- Public launch preparation.

**Exit criteria:** The platform can onboard, support, and bill paying doctors safely.

## Milestone 6 — Expansion

Prioritize based on user evidence:

- Appointments and serial management.
- Follow-up reminders.
- Staff roles.
- Patient portal.
- AI-assisted documentation.
- Diagnostic integrations.
- Pharmacy integrations.
- Clinic and hospital plans.

Do not implement every expansion item at once.

---

# 16. Initial Success Metrics

These are planning targets, not guaranteed market benchmarks.

For the first pilot and launch, monitor:

- Number of doctors interviewed.
- Number of doctors onboarded.
- Weekly and monthly active doctors.
- Prescriptions created and finalized.
- Time required to create a prescription.
- Prescription correction/error rate.
- PDF generation success rate.
- Support requests per active doctor.
- Doctor retention.
- Trial-to-paid conversion.
- Monthly recurring revenue.
- Monthly churn.
- Security incidents and unauthorized access attempts.

Avoid optimizing for prescription volume alone. Quality, safety, trust, and sustained doctor usage matter more.

---

# 17. Cost and Delivery Constraints

The initial development budget is limited (target budget below BDT 50,000, excluding the founder's own time unless otherwise decided).

Implications:

- Founder-led engineering.
- Use open-source tools where practical.
- Avoid microservices and expensive managed infrastructure initially.
- Hire part-time UI/UX or frontend assistance only where it has clear value.
- Keep AI usage optional and cost-controlled.
- Start with a small doctor pilot.
- Avoid building mobile apps, pharmacy integrations, and hospital modules before validating the Doctor SaaS.
- Do not compromise on security, backups, or clinical record integrity to save money.

The budget is a constraint, not a reason to skip security or compliance.

---

# 18. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Doctors do not adopt the workflow | Interview and prototype-test before building too much |
| Prescription editor is too slow | Observe real consultations and optimize keyboard-first workflows |
| Cross-tenant data exposure | Backend authorization, database constraints, RLS where appropriate, and adversarial tests |
| Incorrect medicine data | Document sources, review updates, and provide correction workflow |
| AI produces unsafe content | Draft-only assistance, doctor approval, clear labeling, evaluation, and fallback |
| Data loss | Automated backups, off-site copies, and restore drills |
| Vendor lock-in | Provider adapters and portable data formats |
| Scope expansion | Phase gates and evidence-based prioritization |
| Regulatory uncertainty | Local legal and healthcare-compliance review before launch |
| Budget overrun | Narrow MVP, staged spending, and pilot validation |

---

# 19. Decisions to Keep Open

Do not silently make irreversible product decisions. Record significant decisions in Architecture Decision Records (ADRs).

Items requiring validation:

- Final brand identity and domain ownership.
- Exact doctor verification process.
- Required prescription fields by specialty.
- Medicine catalog source, licensing, and update workflow.
- Whether patient identity is phone-based, email-based, or supports multiple identifiers.
- Exact patient consent and sharing model.
- Electronic signature/legal validity requirements.
- SMS and payment gateway providers.
- Data retention and deletion policy.
- Hosting region and applicable data residency obligations.
- AI provider, data-processing terms, and clinical safety evaluation.
- Exact subscription pricing and limits.

---

# 20. Instructions for Claude Code

You are assisting with the engineering implementation of DigiPrescriber, a healthcare SaaS platform.

Treat this document as the initial product and architecture baseline. It is not permission to build the entire future ecosystem immediately.

## 20.1 How to work

1. Inspect the existing repository before changing files.
2. If the repository is empty, propose and then create the agreed initial structure.
3. Do not overwrite existing work without understanding it.
4. Work incrementally in small, reviewable steps.
5. Before a major implementation, explain the plan and affected files.
6. Ask for clarification when a decision affects security, clinical behavior, data ownership, or irreversible architecture.
7. Do not invent clinical rules, medicine data, legal requirements, or regulatory compliance claims.
8. Prefer official documentation and actively maintained dependencies.
9. Pin and document dependency versions.
10. Keep `.env` files and secrets out of version control; provide `.env.example`.
11. Add migrations, tests, and documentation with each relevant feature.
12. Run lint, type-check, tests, and production builds after meaningful changes.
13. Report exactly what was implemented, what was tested, and what remains incomplete.
14. Never claim a feature is secure or compliant merely because tests pass.

## 20.2 Mandatory engineering rules

- Use TypeScript in frontend and backend.
- Use PostgreSQL as the primary database.
- Use Prisma migrations; do not rely on ad hoc production schema changes.
- Use NestJS modules and clear service boundaries.
- Enforce tenant isolation on the server for every tenant-owned resource.
- Never trust client-supplied tenant IDs or role claims.
- Use DTO validation at API boundaries.
- Use transactions for multi-step clinical operations.
- Do not silently edit finalized prescriptions.
- Keep prescription version history.
- Audit sensitive access and clinical changes.
- Do not log passwords, tokens, or unnecessary patient data.
- Do not put patient health information in URLs or analytics events.
- Do not use real patient data in development or tests.
- Keep AI optional and outside the critical prescription path.
- Require doctor review and approval for all final prescriptions.
- Write automated tests for authorization and cross-tenant isolation.

## 20.3 First task — Day 1

Do not attempt to implement all modules at once.

Start with the following sequence:

1. Inspect the repository and summarize its current state.
2. Identify installed runtimes and package managers if possible.
3. Propose a monorepo setup using React + TypeScript + Vite for the frontend and NestJS + TypeScript for the backend.
4. Propose the package manager and workspace tooling, with a brief justification.
5. Create the root project structure and development scripts.
6. Add Docker Compose for local PostgreSQL development.
7. Configure environment variables safely.
8. Set up Prisma and establish the initial database connection.
9. Add health-check endpoints.
10. Add linting, formatting, type-checking, and basic CI.
11. Document how to run the project locally.
12. Run all checks and report their results.

Before implementing the tenant, authentication, or clinical schema, present the proposed data model and security approach for review. Do not rush into migrations before the tenancy model is understood.

## 20.4 Definition of done

A task is complete only when:

- The code is implemented.
- Relevant tests are added and pass.
- Type checks and lint checks pass.
- Database migrations are included when needed.
- Security and tenant implications are considered.
- Documentation is updated.
- Known limitations are stated clearly.

---

# 21. Final Product Direction

Build DigiPrescriber as a trusted, doctor-first digital healthcare product.

The immediate objective is not to become a complete hospital or healthcare super-app. The objective is to deliver one excellent, safe, and dependable digital prescription and doctor practice management workflow, validate it with real doctors, and expand only when the product earns that expansion.

**Build the foundation carefully. Validate the workflow. Protect patient trust. Expand in phases.**
