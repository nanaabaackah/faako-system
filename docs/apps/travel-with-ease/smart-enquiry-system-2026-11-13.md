# Travel With Ease Smart Enquiry System

Status: local implementation for review. No staging/production migration, deployment or real enquiry execution has been performed.

## Architecture

The existing TWE public website, API and authenticated Traveller inbox remain the system boundaries. Google Forms are not embedded and no second enquiry database is created.

- `questionnaires/index.js` imports unchanged source exports and exposes a versioned, declarative definition.
- `EnquiryForm.jsx` renders route-specific steps and resolves published service/package deep links from a server-produced catalogue.
- `questionnaire-validation.js` independently recomputes applicability on the API and rejects hidden, deferred, unknown, duplicate or invalid answers.
- `submission.js` snapshots questionnaire ID/version, applicable IDs, labels, sections and answers into the existing tenant-scoped `twe.enquiries.details` JSONB record.
- `Enquiries.jsx` retains the authenticated inbox and presents stored answers by snapshotted section instead of raw JSON.
- The existing transaction, idempotency fingerprint, notification outbox, Turnstile, honeypot, rate limit, request-size limit, exact-origin check, permissions and status audit remain in use.

Questionnaire: `twe-smart-enquiry`, version `2026-11-21.1`.

## Source inventory and branching

Supplied files live under `questionnaires/source/`: Start Here has 7 source items/3 questions; Full Trip Planning has 43 source items/29 questions; Group Trip Planning (Group Lead) has 37 source items/30 questions. Original IDs, wording, descriptions, choices, required flags, order and section associations remain traceable.

- `1428564940` routes readiness, full planning or “not sure”.
- `1653151808` resolves “not sure” and becomes conditionally required.
- `502234433` records only the structured yes/no visa-status answer. The supplied visa type/expiry question `180737542` remains traceable but is deferred.
- Published service links preselect an approved stable service ID/title.
- Open package links preselect package UUID/title. Invalid, closed or sold-out slugs fall back to a labelled general enquiry.
- `1444304495` accepts at most three unique selections in browser and API validation.
- Group Trip Planning requires at least four travellers, limits trip-vibe choices to three, validates GHS/USD/GBP budget amounts and conditionally requires destination and shared-cost details.
- Every active route reaches contact and privacy acknowledgement.

Browser Back uses History state. Refresh preserves URL service/package context but deliberately does not persist private answers in browser storage.

## Data and privacy decisions

These source questions remain in the audited inventory but are not collected:

- `1811901185`, dietary requirements/allergies: health-data purpose, consent, access and retention are not approved.
- `180737542`, visa type/expiry summary: detailed visa information is unnecessary at enquiry stage; the yes/no status question is the approved minimised alternative.
- `1263904381` and `1719024406`, priced add-ons: exact commercial wording is not approved as current policy.
- `1366732008` and `858286919`, declarations/refund copy: source refund wording conflicts with or extends current approved CMS terms. The all-five requirement is retained as metadata for a later approved version.

Visa collection is limited to yes/no. The short intake has no general notes field. Passport numbers, visa details or scans, medical records, payment credentials and uploads are not accepted; historical records remain readable under existing staff controls.

Stored data includes consent/submission timestamps, source path, entry category, service/package snapshots, applicable IDs, question label/section snapshots and answers. Logs do not contain contact details or complete payloads.

## Walkthroughs

General: open `#plan`, choose support, complete only applicable questions, provide contact details, acknowledge privacy and submit through the existing protected endpoint.

Service: the short enquiry snapshots the selected service. Its private emailed continuation opens Full Planning/Premium on the detailed planning path, Group on the dedicated group-lead path, and Readiness on the safe general path.

Package: an open package CTA opens `?package=<published-slug>#plan`, snapshots package UUID/title and uses the safe package intake. No package-specific source was supplied, so it is not claimed as migrated.

## API, database and portal

Endpoint remains `POST /api/public/enquiries`; strict versioned payloads and legacy first-contact payloads are supported. No schema migration is required because existing JSONB supports historical snapshots. Existing records remain readable. The organisation scope remains server-owned.

The Traveller inbox adds status, category, service, package and traveller/reference filters with existing pagination. List queries return only the traveller display name and operational summary fields; they do not fetch or serialize full contact or enquiry details. Opening one authorised, tenant-scoped record retrieves its contact details and readable questionnaire sections. Legacy records use a bounded fallback that hides submission idempotency metadata. Tenant SQL, role permissions, CSRF, optimistic status versions and atomic status audit are unchanged.

### Answer corrections — 28 December 2026

`PATCH /api/agent/inquiries/:id` also accepts `answers` (the detailed questionnaire) and `intake` (the first enquiry's trip fields and additional answers). Both are optional and only sent when changed; contact and summary edits work as before.

- Answers are validated with the same rules as a website submission, against the questionnaire version stored on the enquiry: the built-in questionnaire, or `cms.N` loaded from `twe.enquiry_form_versions`. First-enquiry answers use the stored `intakeSnapshot.version`. Versions are immutable, so a correction can never use questions the traveller didn't see.
- The service type (the support and "not sure" routing questions, and the first-enquiry service) can't be changed. Other branching answers can, and questions that stop applying are removed.
- The questionnaire's name, phone and email answers follow the contact details.
- `GET /api/agent/inquiries/:id/edit-form` returns the CMS questionnaire definitions for that enquiry, or `available: false` when a version is missing (those answers stay read-only). It is on the portal proxy allowlist.
- `GET …/corrections` adds `diff` to pending requests: each changed field with its label, before and after.
- Approval, stale-version and fingerprint checks, audit actions and revision history are unchanged. No migration: changes are stored in the existing JSONB columns.
- Manual and older enquiries with no questionnaire keep contact and summary editing only.

### Questionnaire sends — 28 December 2026

Staff can send, and resend, the private questionnaire link from an enquiry in the CMS.

- `POST /api/agent/inquiries/:id/questionnaire-invitations` (body `{ idempotencyKey }`) needs `enquiries.write`, a CSRF token and a session, and is audited as `enquiries.questionnaire_sent`. The same key never sends twice. `GET …/questionnaire-invitations` (`enquiries.read`) returns the send history, whether a send is allowed now, and why not. Both are on the portal proxy allowlist.
- Limits (owner decision): one send per enquiry every 10 minutes, 3 per enquiry a day, 30 a day for the business. Each staff member can also make at most 20 send requests per 10 minutes.
- Every send gives a link that works for 14 days from the send, not from the enquiry. Only the newest delivered link opens; earlier links are refused, both when opening and when completing. Links stop working once the questionnaire is completed. Tampered links fail their signature.
- Website enquiries and staff-recorded ones (WhatsApp, phone, walk-in) can be sent the link if they have an email address. A staff-recorded enquiry is pinned to the active questionnaire on its first send. Archived, anonymised and completed enquiries can't be sent the link.
- The email uses the **Questionnaire invitation** template (CMS Emails, Questionnaires), with a staff preview. It is delivered by the notification worker under a stable provider key. Outside production it goes only to the test mailbox and the subject starts `[STAGING]`. A send replaced or completed before delivery is cancelled, not sent.
- Each send is recorded in `twe.questionnaire_invitations` (migration 048): who, when, which questionnaire version, the link's expiry and the delivery state. Its email status comes from the Resend webhook through `twe.communication_messages`. Log lines carry only the job ID.
- Migration 048 is additive apart from one owner-approved exception: it drops and re-adds the `email_templates` slug check to add `questionnaire-invitation`, and the three feedback templates, which the CMS could already edit but the database refused to save.
- Asking a second, different set of questions is a separate later feature.

## Email and notifications

New enquiries still create the existing notification event transactionally; notification failure cannot erase a saved enquiry.

Portal replies are not implemented. The current outbox supports one acknowledgement per enquiry and a fixed sender template/recipient policy; it cannot safely provide multiple authored messages, previews, message history or inbound replies. No decorative Reply control or delivery claim was added. A later feature needs reviewed message/outbox storage, permissions, audit events, recipient rules and inbound-sync wording.

## Local and staging review

Local URLs:

- Website: `http://localhost:4328/#plan`
- Full Planning: `http://localhost:4328/services/full-trip-planning?service=full-trip-planning#plan`
- Package example: `http://localhost:4328/packages/zanzibar?package=zanzibar#plan`
- Portal: `http://localhost:5188/`
- API: `http://localhost:3090/healthz`

Use synthetic `.invalid` contacts and do not execute a real notification. Before staging: obtain client approval for the question/deferred inventory, deploy code only (no migration expected), exercise general/not-sure/service/package/invalid-package/retry paths, verify filters/legacy records/status audit/roles, and distinguish queued from delivered notifications. Production requires separate approval.

## Remaining decisions and risks

- Detailed Readiness and package-specific questionnaires were not supplied. The group-lead questionnaire is implemented; a separate traveller form remains future work.
- Health-data and commercial/refund/declaration copy need explicit client approval before a new questionnaire version can collect them.
- Full two-way email synchronisation is unavailable.
- Mobile/keyboard/screen-reader browser acceptance remains required before staging approval.
