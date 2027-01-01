# Travel Plans v1.1.0 implementation record

Updated: 19 December 2026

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

The portal does not publish through the public website pipeline. Protected
client proposal/pack access, recipient verification, revision-bound sharing,
payment-gated pack delivery, protected photography and booking-document
selection are implemented. Bounded PDF generation, approved offline delivery,
licensed Pecita packaging and hosted staging acceptance remain incomplete and
must not be presented as delivered.

## Enquiry workspace lifecycle slice

Enquiry Details now supports server-authoritative corrections with a required
reason, optimistic integer versions and append-only original/correction
snapshots. Authorised staff can archive and restore an enquiry without changing
its workflow status, filter active/combined/archived lists and inspect correction
history. The portal reuses the shared fields, dialogs, spacing tokens, loading
states and toast system; PATCH writes now use the same session and pending-write
guard as POST writes.

Communications history and the central email history are connected.
Questionnaire assignment/secure-link controls, linked Travel Plan creation from
Enquiry Details and consolidated activity remain incomplete. Hosted Resend
receipt/replay acceptance and the remaining non-enquiry sender adoption also
remain release gates.

## Data classification

| Data | Classification | Default client/offline treatment |
| --- | --- | --- |
| Destination editorial content | Internal until approved | Approved projection may be shared; shell may cache |
| Pricing and supplier details | Confidential | Approved recipient projection; no shared browser cache |
| Booking references | Confidential | Approved recipient projection; no offline cache by default |
| Passport, visa, medical or identity documents | Prohibited | Do not upload, store, attach or share |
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


## Notification routing and resource-efficiency release gates — 15 December 2026

User direction: production messages must reach their actual intended recipient.
The operational notifications mailbox is for acknowledgement notices and applicable
copies only; it must not substitute for a traveller or staff recipient. Internal
review requests go to authorised approvers; decisions go to the submitting
staff member. Resolve staff addresses from verified, active tenant identities;
do not infer addresses from identifiers or customer contact fields. Client
delivery, confirmation and packs go to the authorised traveller address.
All non-production deliveries, including copies, must fail closed at the final
transport unless directed only to testing@travelwitheasegh.com. Keep staff and
customer delivery records separate, with independent idempotency keys; never
expose secure client access tokens in staff copies. Review notifications do not
trigger customer acknowledgements.

Railway baseline (read-only inspection, 14 Dec 10:00 UTC–15 Dec 10:00 UTC,
hourly average memory samples; MiB):

| Service | Staging average | Production average |
| --- | ---: | ---: |
| Publication worker | 315 | 248 |
| PostgreSQL | 163 | 180 |
| API | 127 | 106 |
| Notification worker | 104 | 74 |

Each environment has four services and one replica each. Publication worker
staging maximum hourly average was 627 MiB. Latest measured volume usage was
1365 MiB staging and 1320 MiB production; backup usage 2294 and 4083 MiB
respectively. Both volumes have 50000 MB provisioned capacity. These are usage
observations, not billing estimates. Railway reported 30-day log, build-log,
HTTP and span retention; 90-day platform metric retention.

Proposed operational retention policy (subject to owner/legal approval for
business data; no destructive production changes authorised by this record):

- Expired auth/verification flows: purge after 7 days; preserve required security
  evidence, never persist plaintext secrets.
- Terminal notification transport payloads: clear promptly after reconciliation;
  retain failed or completed queue metadata up to 60 days after resolution;
  preserve unresolved/ambiguous sends and linked communication history.
- Expired or revoked share links: remove token material when no longer needed;
  retain minimal non-secret access/decision evidence separately.
- Temporary exports, previews and abandoned upload objects: 7 days, only after
  proving that no active or historical record references them.
- Synthetic staging business records: proposed 60 days, with protected UAT
  fixtures excluded; never apply staging cleanup to production data.
- Raw operational diagnostics: target 30 days (or provider policy); exclude
  customer PII and secrets from logs. Keep aggregate metrics instead.
- Business records, original submissions, approved proposals, accepted
  snapshots, delivered packs, audit evidence and communication history: no
  automatic 60-day deletion. Establish explicit purpose-based business
  retention, legal holds and deletion/anonymisation policy before purging.
- Backups: review existing schedules, actual size and restore requirements;
  compare against already documented proposed daily/weekly/monthly policy
  (7 daily, 4 weekly, 6 monthly), not a mandate to create duplicate backups.

Resource-efficiency implementation gates: audit publication-worker idle heap,
build concurrency and retained subprocess/artifact memory first. Reuse existing
notification worker and communication history; prefer bounded shared maintenance
runs over another continuously running service. Measure idle and active memory,
CPU, database query count, actual storage, backup growth and recovery impact
before/after. Review connection pool sizing, bounded pagination, targeted
indexes and idle polling/backoff, and use R2 for files rather than PostgreSQL
blobs except reviewed small metadata. Retention maintenance must be
environment-scoped, batched, indexed, idempotent, dry-run capable, observable
and tested against live references and legal holds. Do not modify append-only
historical migrations or drop historical business records for cost reduction.
Stage changes and verify restores before promotion; do not change production
resource limits, backup schedules or delete data without separate review.

Status (25 Dec 2026): the owner approved these periods and the retention jobs
are built, counting only until `TWE_RETENTION_ENABLED=true`. See
[data-retention.md](data-retention.md). No Railway configuration changes have
been performed. The pending review
notification design must be adjusted before implementation to enforce these
recipient and resource rules.


## Revised business workflow — 15 December 2026

Owner direction: only group trips use proposal acceptance before conversion.
Other planning clients pay their deposit, planning starts, they pay the
remaining balance after planning is complete, and the final travel pack is sent.

- Group proposals: lock a complete participant roster to the approved revision.
  Each participant receives an independent verified capability and records a
  decision. Every required participant must accept the same approved revision
  before conversion. A changed proposal requires fresh approval and acceptance;
  a resend must not reset an existing decision. Group membership and acceptance
  must not be inferred from email delivery. Never expose participant contacts or
  decisions to other participants by default.
- Non-group plans: allow direct travel pack creation from scratch or a linked
  enquiry. No dummy proposal or customer acceptance is required. Track deposit,
  planning, outstanding balance and delivery as independent business states.
  Staff may create a draft while awaiting deposit, but planning begins after the
  deposit is confirmed. The final approved pack is deliverable only after the
  confirmed balance is zero. Do not infer payment from proposal acceptance or
  an email delivery event.
- Payment tracking: manual confirmation initially; configurable agreed planning
  fee and deposit in a single currency, integer minor units, append-only
  attributed payment and reversal entries, optional payment reference and
  confirmed date. Derive paid amount and balance from confirmed entries, not a
  manually toggled paid badge. Distinguish planning fees from estimated trip
  budget and supplier charges. No payment gateway integration, automated debit,
  statutory invoice or assumed tax treatment in this slice.
- Keep staff permissions, internal review, staging test-mailbox enforcement and
  secure delivery controls. Do not require a new Railway service. Store evidence
  in existing database and communication history; no raw client link in staff
  copies. Preserve financial and decision history beyond operational queue
  retention.
- Dashboard: awaiting deposit, planning in progress, awaiting balance, fully
  paid, ready for delivery, delivered packs and group proposals awaiting all
  acceptances. Counts must be tenant-scoped and use actual business states.
- Release acceptance: direct pack creation from scratch/enquiry, deposit gate,
  partial/balance/reversal arithmetic, approved and fully-paid delivery gate,
  complete group roster, per-participant acceptance, blocked premature conversion,
  revision/reissue isolation, no cross-tenant access and no real staging mail.

Implementation order: direct pack creation; payment milestones and manual
ledger; group roster and participant decisions; secure sharing, email delivery
and client view; pack delivery gate and dashboard; hosted acceptance.
No automatic production promotion. The precise fee, deposit and currency are
entered by authorised staff for each client rather than hard-coded.


## Client access and simplified verification — 15 December 2026

Owner direction: final travel pack access must remain valid until approximately
one week after the trip. Verification must be simple and use a six-digit code.

- Final pack expiry is derived from the approved trip end date, including the
  seven full following calendar days (Ghana/UTC midnight at the start of day
  eight is the exclusive boundary). It is independent of when the link was
  sent. Group proposal decision links retain the separate seven-day issue window.
- Resend/regenerate must preserve the trip-based expiry. Recalculate on
  approved trip date changes and reissue against the new approved revision
  where required; revoked or superseded grants remain invalid. Expiry does
  not delete business records. Show the access-until date and a helpful
  expired-link state. Reject issuance after the approved expiry boundary.
- One straightforward client verification screen: open private link, request
  the code at the already registered email, enter the six digits, and open
  the proposal or pack. No account creation, password or retyping the email.
  Support paste, mobile numeric keyboard and one-time-code autofill, one
  Verify action with processing state, and a clear resend cooldown. Avoid
  exposing the complete recipient email on an unverified link.
- Keep randomly generated six-digit strings (including leading zeroes),
  ten-minute code validity, five attempts per code, 60-second resend
  cooldown and existing per-share/request limits. Store only keyed code MACs.
  Verification and protected document access are independent of link expiry.
- Preserve verified client access during ordinary navigation without needless
  repeated prompts; review pack session duration and device security before
  enabling the final pack. Never persist raw access codes in browser storage.
- Acceptance: leading zeroes, paste/autofill, wrong code, expiry, resend,
  replay, early pack issuance, in-trip and post-trip access, approved date
  changes, regeneration and revocation.

Implementation: proposal backend code generation, validation, email copy and
unit tests updated to six digits. Final pack date policy helper and unit tests
added. Client screen and actual final pack sharing/delivery endpoints still
need integration and hosted acceptance; no activation authorised.

### Remembered recipient access

Owner direction: do not require clients to verify repeatedly. Once email is
verified, remember the browser for the lifetime of that valid private link.
Remove the former 15-minute recipient-proof expiry. The verified proof is
bound to the same share, tenant, environment, generation and recipient as the
link (v2; v1 proofs were also revision-bound), carries the expiry used for its
cookie, and has a separate cryptographic purpose. Keep it in a
host-only HttpOnly, Secure (hosted), SameSite=Strict cookie scoped to the
proposal API. Client calls use credentials: include and first attempt to open
with the saved cookie; only prompt for the six-digit code when verification
is needed. Never expose proofs in JSON, localStorage or URLs. A different
browser, cleared cookies or a revoked/replaced link may require fresh email
verification. A resend of the same link does not invalidate the cookie.
Final travel pack delivery and client access must adopt the same remembered
access policy, with the approved trip-based expiry rather than a 7-day issue
window. Protected document permissions remain separate and may use short-lived
download grants without repeated email verification. Cross-proposal-to-pack
session reuse is not implemented by this share-specific foundation.


## Final travel pack template — 16 December 2026

The supplied 22-page travel pack is the design and information-architecture
reference, not a content source for other clients. Do not commit the sample PDF
or its personal information, booking references, dates, contact numbers or images.

Use the current published TWE company typography (CMS-selected display and body
families and existing Inter UI accents) throughout. The handwritten welcome
letter and personal closing note in the reference use Pecita; reserve Pecita for
personal note text only, not headings, labels, body content, tables, or buttons.
Load a licensed full Pecita webfont from approved brand assets when available.
The PDF contains a subset and must not be repurposed as a webfont. Until supplied,
use the company body font as fallback. Keep signatures within approved brand
typography unless explicitly specified otherwise.

Reference layout and required editor/client parity:
- Cover (p1): destination image, personalized headline, prepared-for name, trip
  dates and duration. Use actual approved trip dates; never copy example values.
- Contents (p2): navy/gold navigable contents, adapted to responsive web rather
  than hard-coded PDF page numbers; support return to contents.
- Welcome (p3): editable personal letter, optional sign-off, verified TWE contacts.
- Trip at a glance (p4): destination, duration, purpose, traveller count, highlights,
  practical facts, optional personal note.
- Quick access (p5): screenshot-friendly flight, accommodation, arrival,
  transfer and contact essentials derived from approved content when possible.
- Days at a glance (p6): derived day summaries.
- Flights (pp7–8): outbound/return, local times, connections, baggage, check-in
  and reminders; booking references require appropriate recipient permission.
- Accommodation (p9): photo, confirmed stay information, inclusions, transfers,
  contact details and travel notes; confirmation references restricted.
- Travel insurance (p10): editable optional information, never imply coverage
  or copy sample provider benefits into new plans.
- Itinerary (pp11–17): day-by-day time-labelled activities, pickup instructions,
  costs, booking confirmations, tips and checklists. Support Day 0 where needed.
- Dining and transport (p18); destination cheat sheet and budget (p19),
  including already-paid vs estimated remaining expenses; categorized packing
  checklist (p20); safety and wellness with emergency contacts (p21).
- Closing (p22): navy/gold thank-you section, personal note in Pecita.

Retain flexible section selection/order; hide missing/disabled content and avoid
duplicate data. White reading surfaces, navy headers, restrained gold rules,
responsive cards and timelines, accessible icons rather than emojis. Keep
private content behind existing verified access. Media/document access, personal
welcome letter, structured practical facts, complete flight/activity details,
checklist interaction, protected booking references and editor parity still need
implementation. Current first-pass cover/contents/quick access/day summaries
and closing style reuse the existing approved projection; no extra service or
new public access activation. Confirm font asset licensing and visual QA before
release.

### Attachment minimisation — owner decision

Accept optional standard booking attachments only: flight e-tickets, hotel confirmations, transfer vouchers, activity tickets and ordinary booking confirmations. Do not accept passports, visa files, identity scans, medical records or documents containing sensitive identity or medical information. Visa requirements may be described as general guidance without storing the actual documents. All permitted attachments remain confidential, recipient-scoped and private; never use the public media library. The upload UI must restrict document categories and require the staff member to confirm the contents contain no prohibited material before transferring bytes. File type checks and malware screening are not a substitute for content classification. Keep upload disabled until screening and storage controls are operational. Prevent new sensitive records and references; deny client access to legacy sensitive records. Do not delete historical data automatically; if legacy records exist, report them for an authorised cleanup. No sensitive documents have been inspected or migrated by this change.


## Phase 4 — Privacy and data governance (16 December 2026)

Apply across the TWE website, CMS, API, enquiries, questionnaires, travel
plans, notifications, media, analytics and backups. Establish a reusable
Faako privacy engineering baseline with application-specific obligations.

Proposed retention targets, subject to controller validation (not statutory periods):

| Record | Proposed retention |
| --- | --- |
| Verification codes | 10 minutes; invalidate on use or attempt exhaustion |
| Client pack access | Trip end + seven full days |
| Permitted booking attachment bytes | Trip end + 30 days, unless lawful hold |
| Unsuccessful enquiries | 90 days from closure |
| Completed travel plans | 12 months after trip; then minimise or anonymise |
| Technical logs | 30 days |
| Security audit logs | 12 months |
| Financial records | Applicable statutory and contractual periods |
| Backups | Rolling 30 days, subject to recovery and provider validation |

Access expiry is not deletion. Inventory copies including revisions, backups,
object versions, exports and outbox payloads. Preserve legal holds, financial
integrity and audit history. Do not store passports, visas, identity scans,
medical records, biometrics or card credentials. Only permitted standard
booking attachments may be stored privately. No client documents or private
tokens in analytics, logs, source control or AI prompts.

Release gates:
- Inventory data, purposes, lawful bases, roles, provider locations and flows.
- Verify Ghana DPC registration and obligations; assess applicable GDPR/UK GDPR,
  transfer safeguards, processor contracts, notice, rights and incident handling.
- Use existing workers for bounded, indexed and idempotent retention jobs.
  Implement dry-run counts, hold/exception controls, deletion verification,
  object cleanup, backup recovery and reapplication of deletion decisions.
- Require explicit retention approval and isolated/staging verification before
  enabling irreversible jobs. No automatic historical deletion.
- Establish staff procedures for access, correction, erasure and incidents.
  Check least privilege, secret rotation, log redaction and environment isolation.
- Verify Railway backup/log retention and R2 lifecycle configuration; use synthetic
  staging data and the designated test mailbox. Production sends to actual clients.
- Use ISO 27001/27701 as control references, not claims of certification.

No new Railway service, deletion job or provider configuration change is
authorised by this planning entry. Complete Phase 3 and hosted acceptance
before activation.

### Verification retention implementation

Codes expire after ten minutes and are unusable after expiry, successful use or attempt exhaustion. The existing notification worker runs an hourly bounded cleanup of expired, revoked or exhausted code MACs (up to 200 per verification table, scoped to the environment and organisation). By default it reports dry-run counts; set `TWE_VERIFICATION_RETENTION_ENABLED=true` only after migration and staging checks. Cleanup nulls code MACs rather than deleting rows or resetting resend counters. No business records, attachments or audit events are deleted by this job. Attachment and broader record retention require separate legal-hold, recovery and deletion controls before activation.


### Booking attachment upload gate — Cloudflare Free plan

Use the existing Cloudflare Zero Trust organisation and Gateway antivirus for
staff upload traffic, subject to hosted verification. No separate antivirus
Railway service is planned. Cloudflare Access authentication alone does not
prove that a particular request was inspected.

Operator setup and staging acceptance:
- Enrol uploading staff devices in Cloudflare One Client (WARP), Traffic and DNS
  mode, with the trusted inspection CA and Gateway HTTP proxy/TLS inspection.
- Enable upload antivirus and fail-closed handling of unscannable files.
  Gateway Free supports scanning up to 15 MB; use a 10 MiB app limit.
- Require the organisation's Gateway posture on the upload-specific Access
  application/policy; avoid forcing all customers or ordinary CMS navigation
  through Gateway. No bypass or service-token exception for upload.
- Check split tunnels, Do Not Inspect/Do Not Scan exceptions, raw-file request
  scanning support and Access token scope. Validate the dedicated upload audience
  at the API and prevent bypass via the general portal proxy, direct Railway
  hostname, alternative endpoint, replayed session or ordinary Access token.
  Gateway posture is a routing control, not a per-file clean verdict.
- Test the actual upload request format using synthetic clean files, the harmless
  standard antivirus test file, an unscannable file, an oversized file and a
  non-enrolled device. Confirm Gateway logs and absence of stored objects for
  blocked requests. If reliable inspection and non-bypass cannot be demonstrated,
  leave uploads disabled and evaluate a private server-side scanner instead.
- Limit to PDF/JPEG/PNG, approved booking categories, staff confirmation that
  contents exclude passports/visas/identity/medical information, and server-side
  content signature, size, permission and pack ownership checks. Antivirus is
  not a sensitive-document classifier.
- Store approved files only in an environment-specific private R2 bucket; no
  public URL or ordinary media-library ingestion. Keep existing recipient grants.
- Enforce trip end + 30 days attachment retention after validation of legal holds,
  object deletion verification and recovery controls. R2 lifecycle rules alone
  cannot derive retention from the trip end date or enforce database legal holds.

References:
https://developers.cloudflare.com/cloudflare-one/traffic-controls/http-policies/antivirus-scanning/
https://developers.cloudflare.com/cloudflare-one/reusable-components/posture-checks/client-checks/require-gateway/
https://developers.cloudflare.com/cloudflare-one/traffic-controls/get-started/http/

This is an infrastructure acceptance gate, not evidence of configured Gateway
or a completed upload implementation. Do not enable upload or pack delivery
until the required checks have passed. No change to live Cloudflare settings
or production data is made by this entry.

### Application upload preparation

The booking upload service validates category, explicit content confirmation,
file signature, 10 MiB limit, permissions, draft pack and deposit before storing
anything. Pending metadata tracks failed or ambiguous storage writes without
making them available. Private storage writes use the existing S3 client. The
CMS lists available attachments scoped to the current pack. The upload UI and
API are intentionally disabled: no inspection verifier is injected and the
normal portal proxy does not allow upload POSTs. A dedicated verified Gateway
path and staging tests are required before integration. File signatures and
staff confirmation do not replace malware screening. Pending object cleanup
and retention enforcement remain release gates.


## Phase 4 — UX copy and instruction audit

Audit the entire TWE experience, not only the new travel planning module:
public website, forms, client proposals and Travel Packs, CMS dashboard and
navigation, content/media editing, email management, staff/account settings,
modals, confirmations, empty states, validation, loading states and emails.

Acceptance rules:
- Use short, action-oriented headings, labels and messages. Remove redundant
  introductory paragraphs, explanations of obvious controls, repeated steps,
  decorative subtitles and developer-oriented implementation terminology.
- Do not narrate internal APIs, queues, database records, providers, code
  generations, schemas or infrastructure in ordinary client or CMS workflows.
  Keep troubleshooting and technical details in role-restricted diagnostics
  or engineering documentation. Use plain-language statuses and next actions.
- Prefer a clear control and a concise contextual hint over an instructional
  paragraph. Use progressive disclosure for genuinely necessary longer help,
  without adding tooltips or steps everywhere.
- Loading: one appropriate indicator, no repeated loading captions or
  simultaneous spinner/skeleton for the same operation. Uploads use progress;
  buttons show their processing state. Feedback uses the existing Sileo/Faako
  toast pattern rather than duplicated success/error sentences.
- Preserve required consent, legal/privacy notices, payment conditions,
  cancellation consequences, sensitive-document exclusions, meaningful
  accessibility text, security warnings and necessary travel instructions.
  Do not shorten approved CMS marketing/editorial content or travel itineraries
  simply because they are long; remove redundant product-interface copy.
- Keep TWE typography, brand style, icons instead of emojis and 4/8-point
  spacing. No redesign or unnecessary workflow changes as part of copy cleanup.
- Review desktop and mobile at every major workflow; check labels, wrapping,
  empty/loading/error states and whether the next action is understandable.
  Record changed surfaces and before/after examples, distinguish intentional
  retained copy from omissions, and confirm no loss of functionality or
  mandatory disclosures. Include synthetic browser regression evidence.

This is a Phase 4 release requirement. Phase 3 functional verification and
promotion to develop remain separate from this audit.

### Editorial pack content and protected photography

The client-facing Travel Pack now uses a separate allowlisted projection of the approved revision. Pack-only welcome, purpose, practical information, insurance guidance, traveller notes, timed activities, pickup details and estimated activity costs are optional. Hidden and empty sections do not produce navigation items. Existing internal supplier/pricing notes and booking references remain private; staff must explicitly write or copy traveller-visible notes before approving a revision.

Pack editors select cover, stay, itinerary, dining, transportation, recommendation and closing photography from the existing private photo library. Every photo is requested with the verified recipient cookie and pack capability via a credentialed, no-store POST. Only a photo in that share's current approved revision can be resolved. The projection contains opaque photo references rather than media IDs or object keys; archived, non-photo or cross-organisation assets are unavailable. The browser displays local object URLs and releases them on unmount. No public bucket, new service or DB migration is required.

The editorial view reserves styled panels for the cover, contents, tickets and closing; ordinary sections use white space and horizontal dividers. Packing and requirements checkboxes are local to the open page and are not saved centrally. Existing packs need explicit review and approval to add new client notes and image selections; no historical private notes are automatically published. Protected booking attachments retain their existing permissions and configuration.

## Proposal and Travel Pack revision lifecycle — 17 December 2026

Implementation on `feat/twe-travel-plan-amendments` adds an unpublished update
state to the existing Travel Plan aggregate. Starting an update copies the
current approved revision into a new immutable draft while leaving the client
status, approved revision and active access unchanged. Editors can autosave and
submit the update for review. Owners and Superadmins can approve directly,
return it for correction, discard it or publish it. Discard restores the
approved revision pointer; publication advances it atomically and records the
client-visible update date.

Publication keeps each client's existing link (superseded 19 December 2026:
see "Stable client links across amendments" below). The share row moves to the
new revision in the same transaction that queues the update notification. Pack
link expiry is recalculated from the new trip end date. If delivery
configuration is unavailable and recipients need notification, publication
fails closed and the transaction rolls back.

Proposal changes to dates, currency, pricing/budget or agreed flight,
accommodation, itinerary, transportation or inclusion sections are material.
They create a fresh participant roster with pending decisions. Earlier
participant decisions and terms remain append-only. A non-material editorial
change to an already accepted proposal carries each accepted decision forward
with an explicit same-tenant history link. Payments remain on the Travel Pack
ledger and are neither copied nor recalculated by proposal publication.

An approved or delivered group Travel Pack can create a linked proposal from
its accepted proposal snapshot. Once that linked proposal is accepted, applying
it creates a private Travel Pack amendment; the published pack and payment
ledger remain current until the normal pack review and publication workflow is
completed. The exact applied proposal and accepted revision are retained on the
pack for immutable roster and audit resolution.

Local verification completed in this branch:

- focused amendment, migration and portal fixture tests: 25/25 passed;
- isolated PostgreSQL 17.11 suite: 25/25 passed across 52 tables and 656
  synthetic rows, including restart persistence and logical restore;
- API tests: 356/356 passed; portal tests: 89/89 passed; web tests: 126/127
  passed with one intentional source-only artifact skip;
- API, portal and web lint/typecheck/build checks passed. The portal performance
  budget reported 121,438 gzip bytes initial JavaScript and 29,100 gzip bytes
  largest CSS;
- the local browser workspace passed at 320, 390, 768 and 1440 pixels, including
  its no-JavaScript fallback.

No migration has been applied to staging or production, no client email was
sent, and no branch was merged. Hosted delivery, remembered-browser behavior,
hosted mobile acceptance and notification receipt remain acceptance gates.

## Document design, preview and acknowledgement refinement — 19 December 2026

The CMS draft preview and published client renderer now share the Faako travel
document root and section layout contract. Draft preview remains permissioned
and renders the current working revision; client links continue to resolve only
the approved revision. The existing responsive modal now provides explicit
desktop and mobile preview frames.

Classic, Editorial and Immersive now produce distinct cover and section
compositions without changing content:

- Classic is restrained, cream and serif-led with formal dividers;
- Editorial uses large magazine typography, open sections and image-led flow;
- Immersive uses a deeper destination canvas, large cover composition and
  image overlays when approved media exists.

### Phase 7 document redesign (22 Dec 2026)

- Quick Access is a grid of clickable cards in the "Your trip at a glance" card
  style, covering flights, accommodation, when you land, getting around and
  emergency contacts. Each card is a native button with an Iconsax icon that
  scrolls to its section. The first-night "show your driver" block stays
  readable below the cards. Days at a glance are cards that link to each day.
- Itinerary is a timeline. Stays are image-led cards. Dining and
  recommendations are compact cards. Essentials show an icon per fact. The
  recommended budget option has a neutral outline and a label. Inclusions and
  Do/Don't use icon lists. Safety contacts are tap-to-call cards.
- Classic, Editorial and Immersive differ in type, composition and imagery.
  Classic has centred serif titles with a short gold rule. Editorial numbers its
  sections and uses an asymmetric title column on wide screens. Immersive uses
  navy title bands, dark cards and a photo cover with overlaid headings. Notes
  keep Cedarville Cursive in every theme.
- The renderer sizes itself with container queries (`travel-document`) and
  `cqi` units, so the CMS Mobile frame matches a phone. Only the flight ticket
  row scrolls sideways.
- Card stagger, hover lift and smooth scrolling are off under
  `prefers-reduced-motion`.
- The generated PDF draws Quick Access as tiles and matches each theme
  (Immersive navy cover, Editorial numbering, Classic gold rule). Contents rows
  are compact and switch to two balanced columns, so a standard pack's contents
  fits on one page.

Vertical flight tickets, contents navigation, traveller notes, protected
photos, checklists and source section order remain intact. Reduced-motion users
receive the same content without entrance or image animation. Initial private
document loading occupies the available page; component loading and upload
progress retain their existing boundaries.

The Travel Plan list now consumes date-only API values and one shared date-range
formatter. Real dates render as a concise range and a missing range renders
`Dates to be confirmed` once. Draft/amendment saves continue to update the same
authoritative start/end fields.

Initial enquiry and completed-questionnaire acknowledgements are separate,
idempotent outbox events. Customer messages use the saved name and include only
allowlisted submitted destination, trip type, travel dates, traveller count,
service/package and enquiry reference values that exist. The booking disclaimer
is retained. Questionnaire completion does not create a duplicate staff “new
enquiry” message. Migration `041_questionnaire_acknowledgements.sql` must be
deployed before the code that writes the new event type.

The initial Travel Pack send action is exposed once in the sticky builder action
bar only after approval, full payment and delivery configuration are satisfied.
Recipient and booking-document assignment still gate enabling the action. The
existing confirmation, idempotency, link, permission and Sileo feedback paths
are reused. Proposal response actions now state whether the client is accepting,
declining or requesting changes; acceptance does not claim that a booking is
confirmed.

The original reference identifies Pecita for welcome letters, personal notes
and closing messages. The repository does not contain an approved licensed full
Pecita webfont. The PDF subset must not be extracted or repackaged.
Superseded on 20 December 2026: the owner chose Cedarville Cursive (Google
Fonts, OFL) for personal notes instead of Pecita; see "Reference pack parity"
below.

Local evidence:

- TWE API full regression: 361/361 passed, including focused
  acknowledgement/date coverage;
- TWE portal full regression: 91/91 passed;
- TWE web full regression: 128/128 passed;
- isolated PostgreSQL 17.11: 25/25 passed across 52 tables and 658 synthetic
  rows, including runtime grants, restart persistence and logical restore;
- shared UI, portal and web lint/typecheck: passed;
- isolated Chrome layout matrix: proposal and Travel Pack, Classic/Editorial/
  Immersive, desktop/mobile preview modes, and 320, 375, 390, 430, 768 and
  1440px widths passed element-level overflow checks; and
- repository security hook and whitespace checks: passed for the logical
  implementation commits.

This is local evidence only. Migration deployment, hosted notification receipt,
client-link parity acceptance against staging, licensed Pecita acceptance and
production promotion remain open. Production was not changed.

## Launch blocker remediation — 19 December 2026

Readiness audit findings P0-01, P0-02 and SEC-04 are remediated on
`fix/twe-v11-launch-blockers`:

- Group Travel Pack delivery after an applied linked proposal no longer takes a
  row lock on append-only revision history. The previous lock required UPDATE
  privilege that the restricted runtime role does not hold and returned HTTP 500
  for the delivery panel and send action. The integration test now runs this
  path as the runtime role, and a static guard rejects any row lock on a table
  the runtime role cannot update.
- Client proposal and pack routes are limited per private link, so one traveller,
  shared office/mobile address or proxy hop cannot block other travellers. The
  address quota remains as a ceiling of ten times the per-link quota. Hosted
  `TWE_TRUST_PROXY_HOPS` must still be verified against the Railway/Cloudflare
  edge chain.
- Verification codes are limited to ten per link in a rolling day instead of
  ten for the lifetime of the link. Long-lived pack links therefore cannot lock
  out a traveller who changes devices. No migration is required.

Local evidence: API regression suite and the PostgreSQL integration suite on a
disposable PostgreSQL 16 cluster passed; CI remains the PostgreSQL 17 gate. No
hosted environment, migration or client communication was changed.

## Stable client links across amendments — 19 December 2026

Owner direction (audit decision 2): a client's link keeps working after an
approved amendment is published (AMD-01).

- New links are `v2.<share>.<mac>` (proposal) and `p2.<share>.<mac>` (pack). The
  MAC binds purpose, environment, organisation, plan, share id, generation and
  recipient email. Revision, participant and expiry are no longer in the token;
  every request reads the current approved revision and `expires_at` from the
  share row, which must be unrevoked, unexpired and in the same environment.
- Verified-recipient proofs are `v2/p2.<share>.<expiry>.<mac>` with the same
  binding plus the expiry that sets the HttpOnly cookie lifetime. A browser
  verified before an amendment stays verified until that expiry.
- Publishing an amendment updates the active share in place: new revision (and
  proposal participant), refreshed expiry, new notification pair and reset
  delivery state. Queued notifications for the replaced revision are
  suppressed. Share id and generation are unchanged, so the link a client
  already holds resolves to the newly published content. A pack share keeps
  `first_sent_at` and is readable immediately; a materially changed proposal
  returns to `approved` and stays open through the refreshed share while its
  update email is queued (corrected 21 December 2026). Material proposal changes still require every participant to accept
  again through the same link.
- Regenerate and revoke are unchanged: regenerate creates the next generation
  and revokes the previous share, so earlier links stop working.
- Legacy `v1`/`p1` links keep working after an amendment (corrected 21 December
  2026). When the current revision does not match, the API accepts a legacy link
  only if it was signed for the same share, generation and recipient against an
  earlier revision of the plan. The share must still be unrevoked and unexpired.
  This applies to links only, never to verified-recipient proofs.
- A valid link with an outdated browser session returns 401 and asks for a new
  code; it is no longer reported as an unavailable link.
- Refused links log `proposal.link_refused` or `travel_pack.link_refused` with a
  request ID and a fixed `reason` (`malformed`, `not_found`, `revoked`,
  `expired`, `revision`, `plan_status`, `not_sent`, `payment`, `signature`,
  `terms`). Links, names and emails are never logged; clients see one message.
- Migration `042_stable_proposal_links.sql` adds `proposal_shares.refreshed_at`
  and measures the seven-day proposal window from it when set. It is additive
  and compatible with the previous release; deploy it before this code
  (Railway `preDeployCommand` applies it). Rollback is the previous application
  release with the column retained; links issued as v2 would then stop
  verifying and need regeneration, so roll back only before client sends.

Evidence: unit capability tests cover v2 binding, amendment survival and legacy
v1/p1 verification; the PostgreSQL integration suite asserts that publication
keeps share ids and generations, revokes nothing, suppresses replaced
notifications and that links issued before the amendment still verify.

## Staff preview parity — 20 December 2026

Readiness finding UI-01: the CMS preview rendered the raw draft with its own
markup, so staff could see content a client never would (hidden fields,
unstyled layouts) and miss content a client would (pack contents, quick-access
details, flight tickets).

- `POST /api/agent/travel-plans/:reference/client-preview` (`plans.read`, CSRF,
  travel-plan body limit) validates the unsaved working body and returns the
  exact client projection (`projectProposal` or `buildPackProjection`). It
  writes nothing and creates no client capability. Photo references map to
  media ids for the permissioned staff media route; clients still receive only
  opaque references. Standard booking documents are listed as they appear to a
  granted traveller; sensitive documents are never shown.
- The hosted CMS only forwards routes listed in `src/portal/proxy.js`. The
  preview route was missing there until 21 December 2026, so hosted previews
  returned 404 while the local workspace worked. A test now compares every
  travel plan route with that list.
- `@faako/ui/travel-document` holds the one document renderer
  (`TravelDocumentView`, flight ticket, tear ticket, formatting) and
  `@faako/ui/travel-document.css`. The private client page and the CMS preview
  both use it; only verification, the response form, document downloads and
  photo loading differ. The CMS loads it on demand.
- Since 21 December 2026 the preview opens only from the Preview button. Plans
  that are not being edited no longer repeat the document below the record.
  Message history on plans and enquiries is a collapsed section showing the
  number of messages; the central email history page stays open.
- Client feedback: `GET /api/agent/travel-plans/:reference/participants` also
  returns `feedback`: change requests, declines and comments from every version
  of the proposal, with who sent them and when (latest 200). The proposal shows
  them while an update is edited and after it is published. Clients must now
  describe the change when they request one.
- Client responses: each recorded response queues one email to active owners and
  superadmins through the existing review queue (migration 043, deploy before
  the API). It names the proposal and what happened, and links to it; client
  names and comments stay in the workspace. Staging sends to the test mailbox.
- Payment terms no longer ask for a reason (migration 044). Reversing a
  payment still does.
- A proposal with a change request on its current version is labelled and
  filtered as "Changes requested" instead of "Viewed" or "Declined". Stored
  statuses are unchanged.
- Section layouts offered in the CMS (`tickets`, `checklist`, `split`,
  `feature_grid`, `comparison`) were previously styled only in the staff
  preview. The shared stylesheet now styles them, so clients see them too.
- The publish-update confirmation no longer promises a new link; travellers
  keep their existing link (see stable client links above).

Evidence: API projection tests, portal fixture tests (the workspace fixture
uses the same projection), UI formatting tests, and the browser layout check
across proposal/pack, three cover layouts and widths 320–1440 px.

## Reference pack parity, typography and Save as PDF — 20 December 2026

Readiness findings DOC-PAR, TYPO-01 and BR-02, measured against the owner's
current reference travel pack. All schema additions are optional, so existing
revisions validate unchanged and no migration is needed. Rollback note: a
revision saved with the new fields or sections will not validate on an older
build, so roll back only before staff use them, or roll forward.

- Trip: traveller count. Pack details: sign-off, signature name, planner's
  note, structured trip facts (time zone, currency, visa…) and a "when you
  land" checklist.
- Flights: outbound/return label, airport codes and terminals, stops, derived
  duration; pack only: seat, check-in timing, cabin and checked baggage,
  airline policies.
- Stays: pack only: check-in/out times, nights, inclusions, phone, email,
  https directions link, airport transfer. The first stay with transfer or
  check-in details appears as "Your first night · show your driver" in
  quick-access details.
- Itinerary days: city and weekday date; "Pickup" is shown as "Get there".
  Dining: cuisine and price level. Safety: numbered guidance, do's and don'ts.
- New sections: "Know before you go" (label/value facts) and "Trip budget"
  (estimated vs actual per category with totals, pack only; never projected
  into a proposal and not offered in the proposal editor).
- Section "contents description" shown under each entry in What's inside.
- BR-02 booking references: per flight and stay, "Show booking reference to
  travellers". Proposals never include references. Packs include one only when
  the flag is set. Existing items default to hidden, so live packs do not
  change without staff action; items added to a pack default to shown. The
  flag and contents descriptions are not material proposal changes.
- A proposal update merged into an existing pack keeps pack-only item details
  (including flight traveller notes, previously dropped) and keeps pack-only
  trip budget sections.

Typography: self-hosted OFL 1.1 fonts in `packages/ui/src/travel-document/fonts`
(Fontsource 5.3.1 Latin WOFF2, licences alongside). Classic uses Cormorant
Garamond headings and Lato body text; personal notes use Cedarville Cursive;
the signature and pack closing heading use Meow Script. Editorial and
Immersive keep the brand fonts. Fonts are same-origin, so the existing
`font-src 'self'` policies apply; no Google request is made for them.

Save as PDF: replaced on 21 December 2026 by a generated file; see below.

Evidence: API parity tests (projection, validation, booking-reference flag,
amendment merge), UI format tests, portal schema test for new sections, the
browser layout check across proposal/pack, three cover layouts and 320–1440 px,
screenshots of every new block at 375 and 1200 px, and a print-emulated A4 PDF
(17 pages for the demo pack) embedding all four font families.

## Generated PDF, flight tickets, time zones and UI rules — 21 December 2026

Opening block: proposal and pack covers sit directly on the page in every
layout, with no panel, fill or outline. Classic places the photo beside the
text, Editorial uses a wide photo and Immersive a taller one with the largest
heading. Cards have no one-sided coloured borders in the shared document, the
portal, the website enquiry panel or client emails. Full gold outlines that are
part of the approved design stay, including flight tickets. Staff emails keep
their markup because pinned outbox messages are matched against it exactly.

Generated PDF: "Save as PDF" builds an A4 file in the traveller's browser with
jsPDF (`packages/ui/src/travel-document/pdf.ts`). It is not a print of the page.
It reads the same verified projection, so it adds no data access and no server
work. Text is selectable; contents entries, phone, email and map links work.
The library and fonts load only on request. Embedded OFL fonts are subsets for
Latin (including Ghanaian and Turkish letters), Greek and Cyrillic; letters in
other scripts print as "?" and emoji are omitted. Photos that cannot be loaded
are left out and reported in a toast. Attached documents are listed, not merged.

Flight time zones: departure and arrival have an optional IANA `timeZone`. The
entered clock time is the source of truth and the offset is derived for that
date (`packages/validation/src/zoned-time.js`). Previously the builder converted
times with the staff member's computer time zone. The API rejects unknown zones
and clock times skipped by daylight saving. Existing revisions are unchanged and
no migration is needed. Confirming a zone is not a material proposal change, and
a zone set in a pack survives a proposal update for the same airport. Rollback
note: older builds reject revisions saved with `timeZone`, so roll forward once
staff use it.

Flight tickets: one horizontal row in departure order at every size. A ticket
tears when the scheduled departure instant passes, calculated on the page from
the departure time and airport zone. Nothing is stored and no worker runs. If it
passes while the pack is open the tear plays once; otherwise the ticket opens
already torn. Tickets without a confirmed departure zone never tear on their
own. Dragging a stub off is still possible, lasts for that visit only and has no
restore control. A torn ticket does not mean the flight left or was boarded. The
state relies on the device clock being correct.

## Creating a travel pack from an accepted proposal

**Create travel pack** first shows a short summary, read from
`GET /api/agent/travel-plans/:reference/conversion` (`plans.read`; nothing is
changed):

- **Moves across:** travellers who accepted, the pricing option(s) they chose,
  and the visible sections.
- **Left out:** pricing options nobody chose. Hidden sections move across but
  stay hidden.
- **Still needed before sending:** flights or stays without a booking
  reference, and more than one pricing option still listed.

Conversion keeps only the chosen pricing options. If anything is removed, the
pack starts from a new revision; the accepted proposal stays unchanged as the
pack's proposal snapshot. With no recorded choice, every option stays and the
pack asks staff to keep the booked one. Applying an accepted proposal update to
an existing pack follows the same rule. Payment terms and delivery conditions
are unchanged.

Until it is delivered, the pack shows the same **Before sending** list. When a
proposal started from an enquiry, the group roster starts with that client's
name and email.

## Proposals are for group trips only — 28 December 2026

Owner decisions: proposals are for group trips only. Every other enquiry gets
a travel plan, which the client receives only through Travel Pack delivery.

- **What counts as a group trip:** an enquiry whose service is Group Trip
  Planning (`details.selectedServiceId = 'group'`), checked live each time, so
  it follows the enquiry's current service. Package enquiries count as
  non-group unless the visitor chose the group service. Plans made from scratch
  or a template stay allowed, because staff created them as group proposals on
  purpose.
- **CMS:** group enquiries show **Create proposal** (Proposals). Others show
  **Create travel plan**, which opens Travel Packs and creates a draft at the
  Travel Pack stage. Picking a non-group enquiry in the Proposals create form
  shows an error.
- **API (authoritative):** for a non-group plan, these are refused with `409
  proposal_group_only` and audited as `travel_plan.proposal_rejected_not_group`
  (references only, written after the refused transaction rolls back):
  - creating a proposal;
  - locking a roster;
  - sending;
  - link resend and regenerate;
  - starting or publishing a proposal update;
  - starting a linked proposal from a pack.

  Revoking a link, converting an accepted proposal, pack delivery and client
  links that are already out are unchanged.
- **Older non-group proposals:** if none was ever sent, staff use **Turn into
  travel plan** (`POST /:reference/turn-into-travel-plan`, `plans.write`,
  audited as `travel_plan.turned_into_travel_plan`). It moves the plan to the
  Travel Pack stage as a draft with the same content, and it needs review and
  approval before delivery. If one was already sent, its links keep working and
  can be revoked, and acceptance still converts it, but it can't be sent again.
- No migration.

## Dining price levels follow the trip currency — 21 December 2026

Dining price levels (1–4, stored as numbers) show the sign of the currency set
at the start of the trip instead of a fixed cedi sign: ₵₵ for GHS, $$ for USD,
€€ for EUR, ££ for GBP. Currencies without a single-character sign, such as KES
or CHF, show "Price 2 of 4". The same helper (`travelPriceLevel` in
`@faako/ui/travel-document`) drives the CMS editor, the CMS preview, the client
link and the generated PDF. Changing the trip currency changes only the sign;
no amount is converted. Saved levels are unchanged.

List dates were audited at the same time. The list shows the dates of the
version the client has; while an update is still a draft, the list keeps the
published dates and refreshes when the update is published. No defect was
found, so nothing changed there.

## Post-trip feedback and reviews — 22 December 2026

Added to v1.1.0 as P1. The audit of existing reviews, notifications, scheduling,
client access and settings, the implementation plan, owner decisions D1–D13 and
the release acceptance checklist are in
[`post-trip-feedback-v1.1.md`](./post-trip-feedback-v1.1.md). The decisions were
approved and the feature is built (implementation notes in section 14 of that
document). Travel plans show a Feedback panel once the trip has ended, and staff
can mark a trip cancelled so no request goes out. v1.1.0 release acceptance
includes that checklist.

## Overpayments, credit and refunds — 29 December 2026

The ledger records what the MoMo or bank statement shows, even when a client
pays more than the planning fee. Payments stay per plan; group trips are not
split per participant.

- **Overpayment:** a payment above the outstanding balance is recorded in full.
  Staff must tick a confirmation and add a note. The audit action is
  `travel_plan.overpayment_recorded`.
- **Credit:** `overpaidMinor = max(0, net paid − fee)`, with status `overpaid`
  while it is above zero. The pack still counts as fully paid, so delivery is
  allowed. The payments panel shows an "Unresolved credit" notice with the
  amount and two choices: record a refund, or edit the terms.
- **Fee changes:** raising the fee uses the credit first (balance = fee − net
  paid). Lowering the fee below the amount paid needs a confirmation and a
  reason, and adds a `travel_plan.fee_reduced_below_paid` audit record next to
  the usual `travel_plan.fee_terms_saved`.
- **Refund:** a new immutable ledger kind, `refund`, posted to
  `POST /api/agent/travel-plans/:reference/payment-refunds`. It needs a
  reference, a date and a note, cannot exceed the credit, and reduces net paid.
  Owner or Superadmin only (`plans.approve`), with CSRF and an audit record
  (`travel_plan.payment_refunded`). A refund recorded by mistake can be
  reversed (see "Payment follow-ups — 30 December 2026").
- **Net paid:** each kind is named explicitly (payment +, reversal −,
  refund −, refund reversal +). The API refuses a ledger that contains an unknown kind. The
  dashboard's "payments due" list uses the same SQL.
- **Duplicate references:** a payment reference can be live on only one payment
  in an organisation, across all plans. Matching ignores case, spaces and
  punctuation. A reversed payment frees its reference for the corrected entry.
  A database trigger enforces this, with an advisory lock for concurrent
  entries, and the API reports it as a 409.
- **Replays:** a repeated `operationId` returns the current summary and adds
  nothing; a changed replay is refused.
- **Not built:** transfers of credit between plans, and a second approver for
  refunds. A second approver would plug in at
  `TravelPlanPayments.assertRefundApprover` in
  `apps/travel-with-ease-api/src/travel-plans/payments.js`. It would record a
  pending refund request keyed by `operationId`, and insert the ledger row only
  when a different Owner or Superadmin approves it.
- **Client email:** sent only when staff press "Send credit email" (see below).
  Nothing sends it automatically.

### Migration 049 (`049_payment_refunds_and_reference_guard.sql`)

Additive. It widens the `kind` CHECK to add `refund` (the same drop-and-add
pattern as migration 006), adds a CHECK that refunds have a reference and a
note, and adds the `twe.payment_reference_key` function, a lookup index and the
`guard_travel_plan_payment_reference` trigger. Existing rows are never
rechecked. Staging was checked read-only on 29 December 2026: 12 payments, none
with a reference, so there were no duplicates.

- **Order:** deploy the migration before the API. The previous API keeps
  working against it: it never writes refunds, already subtracts non-payment
  rows, and gets a database error instead of a friendly 409 if it records a
  duplicate reference.
- **Rollback:** roll the API back first, then drop the trigger, the guard
  function, the index, the key function and the refund-details CHECK. Narrow the
  kind CHECK again only if no `refund` rows exist. Refund rows are financial
  records and must never be deleted to make a rollback fit.

### Credit email to the client — 29 December 2026

The owner approved the wording and these rules.

- **Who and when:** an Owner or Superadmin (`plans.approve`) presses "Send
  credit email" in the "Unresolved credit" notice, then confirms a dialog that
  names the recipient. It can only be sent while credit is unresolved.
- **Recipient:** the contact on the enquiry the pack came from. A pack made from
  scratch or a template, or an enquiry without an email address, can't send it.
- **Limits:** the questionnaire invitation limits. That is a 10-minute
  cooldown, 3 a day per pack, 30 a day for the business, and 20 requests per
  10 minutes per staff member.
- **Route:** `GET` and `POST /api/agent/travel-plans/:reference/overpayment-notices`
  (body `{ idempotencyKey }`), with CSRF and the portal proxy allowlist. It is
  audited as `travel_plan.overpayment_notice_sent`. A repeated key returns the
  same send.
- **Delivery:** through the notification worker, once, under a stable provider
  key. Outside production it goes only to the test mailbox, with a `[STAGING]`
  subject. The amounts are stored as sent. If the credit changes before the
  worker picks the email up, it is cancelled, never sent with an old amount.
- **History:** the email appears in the plan's communication history (record
  type `travel_plan`), and data retention redacts it with the plan.
- **Wording:** editable in Email templates as "Overpayment received" (Travel
  Packs group), with `{{paid}}`, `{{credit}}` and `{{fee}}`. `{{credit}}`
  can't be removed. The default is the owner-approved text, adjusted only to
  "your {{trip}}" so it reads correctly.
- **Migration 050** (`050_overpayment_notices.sql`): one new table, and the
  template slug check is widened to add `overpayment-client`, as 045 and 048
  did. Deploy it before the API and worker. Rollback: once unused, drop the
  table and restore the 048 slug list.

### Terms page sentence (approved 29 December 2026, added through the CMS)

> If you pay more than your agreed planning fee, we will let you know and, at
> your choice, refund the difference to the account you paid from or keep it as
> credit towards your planning fee; refunds are made within 7 working days of
> your request, at no charge to you.

### Proposal terms from the published Terms page (1.1.3, 1 January 2027)

Owner decision: proposal terms are the published CMS Terms page, not the
`TWE_PROPOSAL_TERMS_VERSION`/`TWE_PROPOSAL_TERMS_TEXT` variables, which are no
longer read. Sending a proposal (and publishing a material update) copies the
published page, as plain text in website order, into the existing
`proposal_terms_snapshots` row; the version is the page's revision reference
(`REV-YYYYMMDD-…`). A non-material update that carries acceptances copies the
previous revision's terms. Sending fails closed when the page is unpublished or
its text exceeds 12,000 characters. No migration; old snapshots and decisions
are unchanged.

## Payment follow-ups — 30 December 2026

Four follow-ups from the overpayment work. The owner chose the behaviour for
the last two on 30 December 2026.

### Error messages no longer cover dialog buttons

Error messages stay until dismissed, and on phones they used to sit over the
buttons at the bottom of a dialog. While a dialog is open, TWE messages now sit
at the top of the screen and the dialog starts below them. The message area
publishes its height as `--twe-toast-stack`, and is capped at 40% of the
screen. This changes only the TWE presentation (`twe-feedback.css` and the TWE
toast viewport); the other ERP apps are unchanged.

### Dashboard: credit to resolve

"Needs attention" has a "Credit to resolve" group: packs whose net paid is
above the latest planning fee, with the credit amount and the next step
("Refund or keep as credit"). Declined and expired packs are included, because
the money is still held. It uses the same ledger SQL as "Payments due" and is
organisation-scoped.

### Reversing a refund

- On a refund in the payment history, Owners and Superadmins see "Reverse
  refund". It uses the existing `POST …/payment-reversals` route and needs a
  reason. The credit comes back, and the refund stays in the history, marked
  reversed. Each refund can be reversed once; a reversal cannot be reversed.
- It is stored as a new ledger kind, `refund_reversal` (net paid +), linked to
  the refund with the same currency and amount. A trigger enforces the link,
  and it is audited as `travel_plan.refund_reversed`.
- Migration `051_refund_reversals.sql` (additive): widens the kind check and
  replaces the unnamed "a reversal links to what it reverses" check with the
  named `travel_plan_payments_reversal_link`. It finds the old check by its
  definition and stops if it is not there exactly once.
- Rollback: roll back the code first. The previous release refuses (rather
  than misreads) a ledger that holds a refund reversal, so such a plan shows a
  payments error until this release is back. Undo the schema only while no
  `refund_reversal` rows exist. The steps are in the migration file.

### Group trip switch for scratch and template packs

- Packs made from scratch or a template have no proposal or enquiry to show
  they are a group trip. On these packs, Trip details now has a "Group trip"
  switch. When it is on, each flight gets one seat box per traveller (from
  "Number of travellers"), labelled "Traveller 1 seat" and so on.
- Packs from a group proposal or a group enquiry already follow their source
  and show no switch.
- Route: `POST /api/agent/travel-plans/:reference/group-trip` with
  `{ groupTrip: boolean }` (strict). It needs `plans.write` and CSRF, is in the
  portal proxy allowlist, and is audited as `travel_plan.group_trip_marked` or
  `travel_plan.group_trip_cleared`. It changes neither the pack content nor its
  version, so it never conflicts with an open draft.
- Turning it off is refused while any flight has more than one seat filled in.
  Otherwise seats the client still sees would be hidden from staff.
- Migration `052_group_trip_marker.sql` (additive): a
  `group_trip_marked BOOLEAN NOT NULL DEFAULT false` column on `travel_plans`,
  with a check that only scratch and template packs can be marked. It is a
  column rather than part of the pack content, so the previous release can
  still read every pack. Rollback: code first; the column can stay.

### Deployment order

Migrations 048, 049, 050, 051 and 052 run in order on each environment before
the API and the worker that need them.

## Trip lifecycle, closeout and automatic completion — 31 December 2026

Confirmed trips now show Upcoming, Travelling, Awaiting closeout, Completed or
Cancelled, with a closeout checklist, Owner and Superadmin actions to complete,
reopen, cancel and restore (each with a reason where needed), a Trips tab, a
dashboard count and optional daily automatic completion. Cancelling a trip now
needs a reason and moved from the Feedback panel to Trip closeout. Details,
settings and rollout: [trip-lifecycle-closeout.md](./trip-lifecycle-closeout.md).

### Deployment order

Migrations 053 and 054 run in order on each environment before the API and the
worker that need them.
