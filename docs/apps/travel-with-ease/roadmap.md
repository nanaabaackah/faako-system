# Travel With Ease implementation roadmap and decision log

The current executable planning reference is the
[Prompt 03/04 implementation plan](./implementation-plan.md), backed by the
[2026-10-11 repository audit](./repository-audit-2026-10-11.md). It maps verified
Trello cards to two implementation groups; the older phases/technical decision
IDs below remain history, not new launch scope or Trello completion evidence.

## Reconciled release sequence — 13 December 2026

The historical phases below explain the architecture but no longer describe the
next release order. Complete and accept the
[1.0.1 stabilization patch](./release-1.0.1.md) before beginning feature work.
Do not mix Travel Pack schema or UI changes into that patch.

### 1.1.0 — Travel Plans module

Travel Plans are private operational records with Proposal and confirmed Travel
Pack stages, independent of public CMS publication. Staff can create a proposal
or pack from scratch, an approved template or an existing enquiry without
mutating the enquiry. One builder, domain model and renderer serve both stages;
accepted proposal revisions are preserved during conversion. Creation, editing,
approval and delivery must never queue or trigger a public website deployment.

The release scope is:

- reusable branded templates and independently editable sections for trip
  details, bookings, itinerary, accommodation, transport, activities, budgets,
  travel documents, recommendations, packing lists and emergency information;
- autosave with the existing conflict-safe/idempotent write pattern, section
  editing, duplication, live preview, version history and delivery tracking;
- responsive digital delivery, branded PDF export, secure expiring sharing and
  an explicit offline projection allowlist;
- private R2 objects, short-lived server-authorised access, tenant- and
  role-scoped API permissions, audit events and redacted structured logs; and
- focused migration, contract, permission-denial, tenant-isolation, version,
  PDF, share-expiry, offline-cache and browser tests.
- editable revisions for approved/sent/accepted proposals and approved/delivered
  packs, with review, direct owner approval, atomic publication, material-change
  reacceptance, immutable prior decisions, payment preservation and linked
  post-pack proposals.
- automated post-trip feedback and reviews (P1, added 22 December 2026): timed
  feedback requests and one reminder per traveller, a Feedback section in the
  travel pack plus a standalone feedback page, one Feedback & Reviews CMS area,
  follow-up for low ratings, dashboard KPIs, and consented, staff-approved
  publication into the existing website reviews. Audit, plan, owner decisions
  and acceptance criteria: [`post-trip-feedback-v1.1.md`](./post-trip-feedback-v1.1.md).
  v1.1.0 is not promoted to production until this feature passes staging
  acceptance.

The release also includes the shared foundations required to deliver and
support those plans:

- Enquiry Details becomes the central staff workspace with optimistic editing,
  archive/restore, archived filtering and linked questionnaires, Travel Plans,
  communications and audit activity;
- detailed questionnaire assignment, secure-link lifecycle, manual
  send/resend/copy/regenerate/revoke controls, independent submission tracking
  and append-only correction history;
- server-owned Travel Proposal and Travel Pack creation from an enquiry using
  available enquiry data without merging enquiry/questionnaire/plan statuses;
- a central tenant-scoped email message and append-only delivery-event history
  covering enquiries, questionnaires, Travel Plans, Staff Access and later
  communication surfaces; and
- the shared Faako 4-point spacing foundation, favouring 8-point increments for
  routine layouts and adopted progressively rather than through redesign.

Implementation order:

1. Approve the domain/API contracts, permission matrix, data classification,
   offline allowlist and reversible environment-scoped migration.
2. Implement tenant-scoped pack/template/version repositories and audit events
   in the existing TWE API and PostgreSQL service boundary.
3. Add enquiry revisions/archive and independent questionnaire assignments,
   secure links and immutable submission revisions.
4. Generalise communication history around the existing outbox/Resend sender,
   then add verified idempotent webhooks and central delivery queries. Do not
   add polling or a new Railway service.
5. Add private R2 document metadata and expiring access without exposing storage
   credentials or public object URLs.
6. Build create-from-scratch and create-from-enquiry workflows using existing
   portal controls, tokens, autosave and feedback utilities.
7. Add preview, version restoration, duplication, delivery tracking, PDF export
   and bounded offline access in that order.
8. Complete local/isolated verification, staging acceptance and documentation
   before promotion.

The shared revision lifecycle is implemented locally on
`feat/twe-travel-plan-amendments` with isolated PostgreSQL evidence. Deployment
of migration 040, hosted mail/link verification and mobile acceptance are still
required; this is not staging or production completion.

The architectural reconciliation for enquiry history, questionnaire lifecycle,
central communication tracking and spacing ownership is recorded in
[`twe-enquiry-communications-foundation.md`](../../decisions/twe-enquiry-communications-foundation.md).
Its decision is accepted after the additive migration and first enquiry route
contracts passed focused review. Verified Resend delivery webhooks and enquiry
outbox message-ID capture are now implemented locally; central communication
queries/UI, other sender integrations and hosted acceptance remain incomplete.
Open/click tracking is explicitly outside v1.1.0 pending privacy and secure-link
compatibility assessment.

The approved domain and security decision is recorded in
[`travel-with-ease-travel-plans.md`](../../decisions/travel-with-ease-travel-plans.md).
Verified implementation evidence is tracked in
[`travel-plans-v1.1.md`](./travel-plans-v1.1.md).

Google Drive import/synchronization remains a provider-controlled enhancement.
Do not make Google approval a dependency for the core pack editor, and do not
enable scheduled Drive-to-R2 synchronization until OAuth approval and hosted
acceptance are recorded.

### Subsequent compatible releases

Prioritize shared domain foundations before integrations:

1. **Group-trip and itinerary management:** extend Travel Pack trip/traveller,
   itinerary and collaboration contracts rather than creating a parallel trip
   model.
2. **Customer portal and CRM:** expose only server-authorised traveller views,
   consent, communication history and tasks over the same tenant-scoped records.
3. **Payments and financial operations:** add reviewed processor agreements,
   server-derived amounts, idempotent webhooks, refunds/reconciliation and audit
   controls only after booking/CRM ownership is stable.
4. **Advanced analytics:** use the shared analytics architecture, contracts,
   metric catalogue, data-quality and privacy standards; do not create a TWE-only
   Python analytics service or duplicate operational calculations.
5. **Social integrations and AI-assisted planning:** keep provider ports,
   consent and attribution explicit. AI may draft from minimized data but never
   publish, book, pay or send without human approval.

Each release needs a separately accepted brief and migration/security delta.
Items in this sequence are priorities, not authorization to implement all of
them or evidence that a Trello card is complete.

## Current product baseline

**6 November follow-up:** the user approved a footer-based global
[display-currency preference](./display-currency-2026-11-06.md). This reuses the
existing rate/conversion foundation for indicative public prices only. It does
not enable the broader estimator, payments or multi-currency business records
deferred by the October scope below.

The proposed October 2026 scope in
[`Travel_With_Ease_Solution_Roadmap.md`](./Travel_With_Ease_Solution_Roadmap.md)
is the current product baseline pending client approval. It narrows the launch
to the public website, CMS, enquiries, packages, journal, travel footprint and
supporting operations, while deferring the estimator, live exchange rates,
payments, full CRM, itinerary and client portal.

The delivery history below explains the existing foundation; it does not
override the October launch scope. Do not remove or extend the existing
estimator/currency code until the product owner decides whether it should be
feature-flagged, retained as deferred code or separately re-scoped. Public
design work is governed by
[`design-engineering-standard.md`](./design-engineering-standard.md).

## Delivery roadmap

1. **Phase 0 — foundation (this change):** audit, boundaries, data/classification/threat models, provider ports, SQL, environment contract and three workspaces.
2. **Phase 1 — inquiry vertical slice (this change):** Astro storefront, server-calculated multi-currency estimate, inquiry submission, atomic lead/inquiry persistence through a repository port, protected agent lead list, unit/route/output tests.
3. **Phase 2 — consultation to itinerary:** reviewed staff auth, PostgreSQL repository, CRM profile/timeline, trips/travellers, AI sanitiser/provider port, versioned agent approval, booked-itinerary PWA allowlist and sync conflicts.
4. **Phase 3 — transaction and operations:** invoices/Paystack/webhooks, documents/private storage/encryption, notifications/WhatsApp, calendar separation, accounting/export, CMS.
5. **Phase 4 — growth:** content studio, social provider snapshots/attribution, governed reporting using the shared analytics contracts.

Each phase requires lint, typecheck, tests, build, threat-model delta, migrations before dependent code, preview verification and rollback notes. Production launch additionally requires reviewed auth, PostgreSQL, backups/restores, processor agreements, incident response and privacy/legal sign-off.

## Technical decisions

| ID | Decision | Why / consequence |
| --- | --- | --- |
| TWE-001 | Astro storefront, React/Vite portal, Express API | Matches repository standards and creates a hard public/private bundle boundary. |
| TWE-002 | One PostgreSQL database with logical schemas | Preserves relational workflows without needless databases; API roles/RLS add defence in depth. |
| TWE-003 | App-owned travel domain first | Avoids premature shared packages and cross-app coupling. |
| TWE-004 | Repository and provider interfaces | Tests remain deterministic and persistence/integrations are replaceable. |
| TWE-005 | Integer minor units plus decimal-string rates | Prevents JavaScript floating-point money calculations and preserves original currency. |
| TWE-006 | Configurable currency records and provider | New currencies/providers do not require changes to Trips/Estimator/Accounting. |
| TWE-007 | Human approval for AI itinerary/content | AI output is never authoritative; sensitive PII is removed before provider calls. |
| TWE-008 | Explicit offline projection allowlist | PWA convenience cannot silently cache highly sensitive data. |
| TWE-009 | File repository is development/test only | Enables the first local slice; production must use PostgreSQL and fails closed. |
| TWE-010 | No auth-provider replacement/selection in Phase 1 | Existing apps have incompatible session models; selection needs its own reviewed roadmap. |

## Paid/external service register

| Service | Purpose | Cost posture | Alternative | Lock-in risk |
| --- | --- | --- | --- | --- |
| ExchangeRate-API adapter | Market/reference rates | Open endpoint for prototype; paid key/terms must be reviewed for production | Open Exchange Rates, CurrencyAPI, managed bank rate | Low via provider port |
| Supabase/PostgreSQL | Operational relational store and possible auth/storage | Free tier useful for non-production; production usage-based | Managed PostgreSQL + separate auth/storage | Medium; standard SQL and adapters reduce it |
| Paystack | GHS/card/MoMo collection | Transaction fees; no new commitment in this phase | Hubtel/Flutterwave after Ghana requirements review | Medium via payment port |
| WhatsApp Business Platform | Messaging | Conversation/template pricing | Deep links/manual messaging, other BSP | Medium via message port |
| AI provider | Draft itinerary/content | Usage-based, disabled until approved | Another model or no-AI templates | Low via provider port |
| Email/object/monitoring providers | Delivery, private files, observability | Vendor-specific free tiers/usage | Compatible SMTP/S3/monitoring vendors | Low/medium via adapters |

No paid account or credential is created by this phase.

## Phase 1 acceptance and outstanding work

- A visitor obtains a server-computed GHS range, sees its timestamp/staleness and disclaimer, and can submit selections.
- One API transaction/repository operation creates a `new` lead and inquiry with source/consent.
- An authenticated development agent can list leads; the public API cannot.
- Tests cover precise conversion, unavailable/stale rates, validation, auth denial, honeypot/rate limit, creation and list rendering contracts.
- Production persistence and identity remain launch blockers, not hidden fallbacks.

After Phase 1: choose and document authentication; implement PostgreSQL adapter/RLS transaction tests; admin-managed estimator configuration; persistent exchange-rate cache; CRM timeline; trip planning; offline itinerary; then payments/documents and remaining integrations.
