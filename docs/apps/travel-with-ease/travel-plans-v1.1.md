# Travel Plans v1.1.0 implementation record

Updated: 13 December 2026

This record distinguishes verified implementation from approved scope. It does
not claim staging or production acceptance.

## Approved product boundary

Travel Plans contains Proposals, Travel Packs, Templates and Resources. One
builder and rendering contract serves staff editing, the client microsite and
PDF output. Proposal-to-pack conversion preserves the approved proposal
revision and does not re-enter trip data. Travel Plan operations do not use the
public CMS publication pipeline.

## Foundation slice

The first implementation slice provides:

- strict versioned schemas for trip details, covers, itinerary, flights,
  accommodation, budgets, dining, transportation, recommendations,
  inclusions, requirements, packing, safety, documents and closing sections;
- server-derived pricing totals and cross-field date validation;
- tenant-scoped plan, immutable revision, transition, template, resource and
  private document metadata tables;
- staff API contracts for list, create, read, save, submit for review, approve
  and accepted-proposal conversion;
- optimistic version checks, approved/draft separation, append-only audit
  events and explicit role permissions; and
- hosted portal route allowlisting and restricted runtime database grants.

## Portal builder slice

The second implementation slice now provides:

- one permission-gated Travel Plans workspace with Proposal and Travel Pack
  views, without adding parallel top-level product modules;
- proposal creation from scratch or an authorised existing enquiry;
- a shared autosave builder with optimistic version checks, explicit manual
  save, revision history, review submission and approval actions;
- section visibility, duplication, ordering, removal and schema-approved layout
  choices;
- structured editors for trip and cover details, flights, accommodation,
  itinerary days and experiences, budgets, dining, transportation,
  recommendations, inclusions, requirements, packing, safety and closing
  content; and
- a responsive, brand-aligned editorial preview using the existing Faako UI,
  tokens, icons, loading states and toast system.

The portal does not publish through the public website pipeline. Template and
resource CRUD, protected media/document selection, client sharing, recipient
confirmation, PDF generation, delivery tracking and staging visual acceptance
remain incomplete and must not be presented as delivered.

## Enquiry workspace lifecycle slice

Enquiry Details now supports server-authoritative corrections with a required
reason, optimistic integer versions and append-only original/correction
snapshots. Authorised staff can archive and restore an enquiry without changing
its workflow status, filter active/combined/archived lists and inspect correction
history. The portal reuses the shared fields, dialogs, spacing tokens, loading
states and toast system; PATCH writes now use the same session and pending-write
guard as POST writes.

Questionnaire assignment and secure-link controls, linked Travel Plan creation,
communications/activity panels and central email history are not yet connected.

## Data classification

| Data | Classification | Default client/offline treatment |
| --- | --- | --- |
| Destination editorial content | Internal until approved | Approved projection may be shared; shell may cache |
| Pricing and supplier details | Confidential | Approved recipient projection; no shared browser cache |
| Booking references | Confidential | Approved recipient projection; no offline cache by default |
| Passport, visa, medical or identity documents | Sensitive | Recipient grant plus verification; short-lived download only |
| Drafts and revision history | Internal | Staff only |
| Audit and access events | Internal security/operations | Authorised staff only |

## Planned slices

1. Foundation migration, domain repository and API contracts.
2. Portal lists, creation sources and autosave builder. Revision history is
   visible; explicit restore remains pending.
3. Shared spacing tokens and progressive TWE portal adoption without visual
   redesign.
4. Enquiry revisions/archive, independent questionnaire assignments and linked
   Enquiry Details activity.
5. Central communication records, verified Resend delivery events and failure
   actions reused by Travel Plan delivery.
6. Template/resource management and private document upload verification.
7. Approved client projection and responsive microsite.
8. Sharing, recipient verification, Resend delivery and access activity.
9. Bounded PDF generation and explicit offline delivery.
10. Staging security/accessibility UAT, handover and release preparation.

## Reconciled dependency additions — 13 December 2026

The added enquiry and email requirements extend the release but do not replace
the implemented Travel Plans aggregate or portal builder. They introduce these
prerequisites before client delivery:

- enquiry archive is separate from enquiry workflow status;
- original questionnaire submissions remain immutable and staff corrections
  create attributed revisions;
- questionnaire assignment, link and submission states remain independent from
  the enquiry and Travel Plan;
- source-enquiry Travel Plan prepopulation is generated server-side;
- delivery queues remain transport mechanisms while a new communication record
  owns cross-product history; and
- Resend webhook processing is signature-verified, idempotent and tolerant of
  replayed or out-of-order events.

Required hosted configuration is an environment-specific
`TWE_RESEND_WEBHOOK_SECRET` and separate staging/production Resend webhook
registrations. Open/click tracking is not approved in this slice. Migration 026
now establishes the additive data boundary for enquiry archive/versioning,
append-only enquiry revisions, questionnaire assignments/links/submission
revisions and central communication messages/delivery events. Questionnaire and
communication queries and interfaces remain planned. Enquiry lifecycle routes
and their staff interface are now implemented. The existing enquiry outbox now
persists both Resend provider IDs, and the API implements raw-body signature
verification, immutable idempotent event recording and out-of-order delivery
status reduction. Other sender integrations and hosted receipt remain open.

## Acceptance evidence

Foundation local evidence on 11 December 2026:

- API lint and typecheck: passed.
- Focused Travel Plan tests: 4/4 passed.
- Full TWE API regression suite: 285/285 passed.
- API/CMS production build: passed; existing portal gzip budgets remained
  within limits (`initialJs` 120403, `largestJs` 120403, `largestCss` 28044).
- Isolated PostgreSQL 17.11 migration/repository/restart/backup/restore drill:
  19/19 passed. It verified restricted runtime grants, tenant isolation,
  optimistic writes, immutable revisions, proposal conversion and exact logical
  restore without touching an existing database.

These are local implementation checks, not staging acceptance or deployment
approval. CI runs, staging artifacts and UAT decisions must be added as each
slice is promoted.

Portal builder local evidence on 13 December 2026:

- portal regression suite: 75/75 passed;
- portal lint and typecheck: passed;
- portal production build: passed;
- performance budget: `initialJs` 120539 gzip bytes, `largestJs` 120539,
  `largestCss` 28086 and one static initial chunk;
- Travel Plans remained lazy-loaded (`36.03 kB`, `9.11 kB` gzip after the
  structured editors); and
- repository security hook and whitespace checks: passed for both portal
  commits.

Enquiry and communication schema evidence on 13 December 2026:

- migration inventory and additive/history source checks: 6/6 passed;
- full TWE API regression suite: 286/286 passed;
- API lint, typecheck and production build: passed;
- isolated PostgreSQL 17.11 suite: 20/20 passed, including tenant-scoped
  questionnaire assignment, immutable enquiry/submission/delivery history,
  duplicate provider-event rejection and restricted runtime grants;
- restart persistence and logical dump/restore equality: passed across 40
  tables and 496 synthetic rows; and
- no shared, staging or production database was modified.

Enquiry workspace lifecycle evidence on 13 December 2026:

- focused enquiry and Travel Plan API tests: 6/6 passed;
- full TWE API regression suite: 286/286 passed;
- portal regression suite: 76/76 passed, including the real isolated HTTP
  workspace test;
- API and portal lint, typecheck and production builds: passed;
- portal performance budget: `initialJs` and `largestJs` 120588 gzip bytes,
  `largestCss` 28176 and one static initial chunk; and
- repository security hook and whitespace checks: passed.

Resend delivery webhook local evidence on 13 December 2026:

- exact raw-body signature, timestamp freshness, unsupported-event, replay,
  out-of-order and unmatched-message retry tests: passed;
- full TWE API regression suite: 290/290 passed;
- API lint, typecheck and production build: passed;
- isolated PostgreSQL 17.11 suite: 20/20 passed, including atomic originating
  message persistence, restricted runtime grants, restart persistence and exact
  logical restore across 40 tables and 497 synthetic rows; and
- no shared, staging or production database was modified. Hosted webhook receipt,
  central history UI and production acceptance remain open gates.

PR [#317](https://github.com/nanaabaackah/faako-system/pull/317) remains open
against `develop`. It was mergeable and its new CI run was pending when this
record was updated. Responsive visual QA, CI completion and staging acceptance
are therefore still open gates.
