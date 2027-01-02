# Travel With Ease security architecture and threat model

> Current policy: the final launch brief explicitly authorises TWE Superadmin
> business/content/publishing access as well as technical duties. The
> [November 4 CMS extension](./cms-access-imagery-activity-2026-11-04.md)
> supersedes older technical-only/support-only wording below. Role changes,
> handover and audit separation retain tenant, Access/MFA, session and CSRF
> boundaries. Provider ownership is never granted through application roles.

> Handover update, 2026-11-09: the staging developer transition uses two
> independent, Access-verified portal sessions and a single-use ten-minute
> client approval. The old raw-assertion terminal input path is removed. The
> transaction preserves an active Owner, records immutable role/audit history,
> and revokes both affected application sessions. Production execution remains
> disabled.

> Implementation update, 2026-10-25: [hosted startup correction](./hosted-startup-2026-10-25.md)
> supersedes the production API blanket block and startup release-SHA requirement
> below. Both hosted API environments require verified persistence and Access;
> SHA remains mandatory for publishing. Worker and live-acceptance gates remain.

Current release gates: [readiness check](./readiness-check.md) and
[staging startup verification](./staging-activation-2026-10-24.md).
Staging API startup is conditional on the checked PostgreSQL/Access preflight
and adapter binding. Production and background workers remain blocked pending
separate live acceptance.

## Staff profile and technical-information boundary — 2026-12-03

Authenticated staff profile data is stored in tenant-scoped
`twe.staff_profiles`. Verified email, assigned role and workspace membership
remain authoritative and read-only. Profile photographs are decoded and
re-encoded as bounded 512 × 512 WebP bytes in the private profile table; they
never enter the public media library and may be read only by the same active
staff session.

Owner and Editor session, staff, activity, publication and revision responses
use readable names and stable business references. They omit internal user,
organisation, audit, revision, publication and provider identifiers.
Superadmin may receive those identifiers only within a `technicalDetails`
object that is collapsed by default in the portal. No role receives secrets,
tokens, credentials or unredacted provider errors. These restrictions are
enforced by API DTOs and tenant/permission checks, not only by hidden controls.
Migration `023_staff_profiles.sql` is backward-compatible and must be deployed
before code that reads the new table.

Current authentication changes and threat decisions are in the [Cloudflare Access
and platform administration record](./access-platform-admin-2026-10-23.md).
The executable uses Access, not the historical OIDC adapter described below.
Platform Admin has no implicit client-record or publishing permission. Owner-only
support approval is expiring and audited; email headers cannot confer any role.
Live policy/MFA and alternate-host verification remain mandatory and incomplete.

The [2026-10-11 repository audit](./repository-audit-2026-10-11.md#8-security-risk-register)
records code-backed implemented controls, current risks and Ghana privacy/legal
approval boundaries. Use its numbered register and the linked implementation
plan for remediation; target controls below must not be read as completed work.

## App registration and release checks

All three applications declare `appSystem.js` security metadata. The API uses
`api-service`, the portal is an `authenticated-workspace` using a separate
Access-verified Express host and PostgreSQL staff sessions, and the public
Astro website is `public-interactive`. Hosted Access has **not** been verified
end to end; there is no hosted development-token fallback.

The localhost app-registry origins are development metadata, not authority to
add production hosts. Runtime `ALLOWED_ORIGINS` must match explicit HTTPS
origins. Staging startup checks actual PostgreSQL 17, organisation/migrations,
non-superuser role flags and authenticated persistent adapters before allowing
requests. Staging acceptance still needs real Access MFA, session, permissions,
origin and recovery testing. Production startup remains blocked. No blanket
staging prohibition or generic OIDC provider/callback gate should be reintroduced.
See [the current readiness check](./readiness-check.md) and
[staging operations](./staging-operations.md).

Current 2026-10-21 controls include exact portal-Origin checks for staff browser
reads, session-bound CSRF for mutations, current staff role/active checks,
single-session and all-device revocation, and persisted login-denial audit.
Drafts/media require sessions; published builds contain only the pinned public
projection. Review remaining hosted/recovery blockers in `staging-operations.md`.
See [env.md](./env.md) for isolation and indexing requirements and the
[engineering standard](./design-engineering-standard.md) for acceptance gates.
Controls below describe the target architecture unless explicitly identified as
implemented; deferred documents, payments, AI and client/offline features are not
launch requirements merely because their future controls are documented.

The API's conventional `src/security/securityHeaders.js` adapter delegates to
`@faako/security`. Its baseline and denied-origin behavior are tested. No header,
authentication or CORS check is bypassed to satisfy the repository security gate.

## Travel Plans security update — 2026-12-11

The v1.1.0 foundation adds organisation-scoped Travel Plan records, explicit
`plans.*` staff permissions, append-only revisions/transitions and classified
private-document metadata. Editors can draft plans but cannot approve, deliver,
read plan audit history or administer documents. Owner and Superadmin hold those
authorities within the TWE organisation only.

Document metadata does not make an object downloadable. Upload verification,
malware scanning, recipient grants and short-lived object access are mandatory
before a document can be delivered. Client capability links, recipient OTP and
access activity are later reviewed slices. Until then there is no public Travel
Plan read route and no offline document cache.

### Revision publication boundary — 2026-12-17

Approved client revisions remain authoritative while staff edit and review a
new amendment. Publication requires owner-level approval, the unchanged base
revision and the same tenant-scoped plan lock. Capability links remain bound to
one revision: old shares are revoked and queued messages suppressed in the same
transaction that advances the approved revision and queues replacement links.
Missing delivery configuration rolls the transaction back instead of leaving a
published revision without client notification.

Material proposal revisions do not copy participant acceptance. Previous
decisions remain immutable and a new roster awaits acceptance. Non-material
carry-forward references the exact earlier decision through a tenant- and
plan-scoped foreign key. Applied post-pack proposals are explicitly associated
with their pack and the exact accepted proposal revision; later proposal edits
cannot change the pack roster. Payment records stay on the pack and remain
append-only.

## Data classification matrix

| Classification | Examples | Controls |
| --- | --- | --- |
| PUBLIC | Published destinations, services, guides, testimonials | Editorial approval, integrity controls, cache/CDN allowed |
| INTERNAL | Supplier notes, draft content, estimator configuration | Staff RBAC, tenant scope, audit on changes, no public API |
| PERSONAL | Name, email, phone, preferences, trip membership | Purpose limitation, consent/notice, scoped reads, retention/deletion workflow |
| SENSITIVE | Itinerary, flight/hotel bookings, emergency contacts, visa status, financial history | Strong RBAC, field minimisation, encryption in transit/at rest, audited access |
| HIGHLY_SENSITIVE | Passport number/scan, visa documents, identity documents, encryption keys | Application-level field encryption, private objects, short signed URLs, no analytics/logs/AI/offline cache |

Notification outbox rows reference the tenant-scoped enquiry until claimed. A
rendered acknowledgement, recipient and private continuation URL are pinned only
for an eligible delivery/retry and are erased whenever the job becomes `sent` or
terminally `failed`. Status, attempts, provider ID and bounded error code remain as
non-message delivery evidence. Provider and recipient-mailbox retention are
separate processor/rights boundaries and are not erased by this database control.

Inquiry Phase 1 accepts only contact and bounded planning data: enquiry/service
classification, destination, timeframe, traveller count, optional budget and a
minimised yes/no visa-status answer. It has no general notes field and does not
accept visa type/expiry details, identity documents, passport data, medical data
or payment credentials. Empty legacy notes are discarded for cached-client
compatibility; non-empty notes fail boundary validation.

The progressive enquiry flow creates one record from the short public intake.
Acknowledgement mail carries a signed bearer link in the URL fragment; the browser
does not send that fragment with the page request or in referrers. The link expires after 14 days and may
complete the versioned questionnaire once. The API verifies the signature, exact
Origin, Turnstile response and tenant-scoped enquiry before transactionally
enriching that record. Identical retries are idempotent; changed replays, expired
links and completed links fail closed without revealing whether an enquiry exists.
Tokens are excluded from portal projections, structured logs and audit events.

The progressive enquiry flow creates one record from the short public intake.
Acknowledgement mail carries a signed bearer link in the URL fragment; the browser
does not send that fragment with the page request or in referrers. The link expires after 14 days and may
complete the versioned questionnaire once. The API verifies the signature, exact
Origin, Turnstile response and tenant-scoped enquiry before transactionally
enriching that record. Identical retries are idempotent; changed replays, expired
links and completed links fail closed without revealing whether an enquiry exists.
Tokens are excluded from portal projections, structured logs and audit events.

## Controls and data flow

- TLS is mandatory. Cloudflare Access with independently enforced MFA, verified JWTs and provisioned staff is the selected hosted identity boundary. Secure `HttpOnly`/`Secure`/`SameSite` cookies, bounded PostgreSQL sessions, revocation, CSRF and per-request permissions remain mandatory. The Phase 1 development bearer path is not a hosted authentication mode; production API startup is still blocked.
- API permission and organisation checks are authoritative. The implemented staff roles are `platform_admin`, `owner` and `editor` with explicit action permissions; platform administration does not grant content or customer-record access. A future customer role/portal is outside this MVP.
- Public submission uses boundary validation, unknown-key stripping, honeypot rejection, body limits, origin allowlisting and bounded rate limits. Request IDs are returned; internal errors are not.
- Structured logs redact credentials, tokens, passport/document keys and request bodies. Audit events are separate, append-oriented and contain references rather than sensitive snapshots.
- Highly sensitive structured fields use authenticated application encryption with versioned key IDs. Keys live in a secret manager/environment boundary, not PostgreSQL. Rotation decrypts with the old version and rewrites with the active version under audited jobs.
- Objects use separate public-media and private-document buckets. Private access is authorised per request and returns a short-lived signed URL. Signed URLs are never persisted or logged.
- Backups are encrypted, access-controlled and restore-tested. Retention jobs anonymise unsuccessful enquiries, completed travel plans and staging test records, delete security audit events and expired sessions, and skip records on hold; payments are never touched ([data-retention.md](data-retention.md)). Provider logs and backups follow the provider settings recorded there.
- Consent records include purpose, version, source and timestamp. Deletion is a workflow across operational rows, derived analytics, object storage and processors, while preserving narrowly required finance/audit evidence.
- Processor register and incident runbooks are required before production: hosting/database, object storage, email, WhatsApp/Meta, Paystack, AI, monitoring, calendar and currency provider.

These controls treat Ghana's Data Protection Act, 2012 (Act 843) as an architecture constraint; launch still requires a Ghana-qualified privacy/legal review.

### Error logs and process failures — 1.1.3

- A failed API request logs `request.failed` with the request ID, method, route pattern (for example `/api/agent/travel-plans/:reference`), status, the response code (`server_error` or `validation_error`), the error class and, when it is a short machine code, the error code (for example a PostgreSQL SQLSTATE or `ECONNREFUSED`). Server errors (5xx) log at `error`; rejected requests (4xx) log at `warn`.
- Error messages, stacks, raw URLs, query strings and request bodies are never logged, because they can hold names, email addresses, amounts or link secrets. A route segment that is not a fixed mount word is dropped. The helper is `src/security/safe-error-log.js`.
- Public link routes, the enquiry form, readiness and the Resend webhook log the same safe cause when they answer 503.
- The API and both workers install `unhandledRejection` and `uncaughtException` handlers (`src/security/process-failure.js`). Each logs `process.unhandled_rejection` or `process.uncaught_exception` with the service name and error class only, then exits with code 1 so Railway restarts the service. The API's `railway.json` allows 10 restarts after failure; the workers' restart policy is set in each Railway service.

## Threat summary

| Threat | Principal mitigations | Residual action |
| --- | --- | --- |
| Public API used to enumerate CRM data | No public read endpoints; opaque IDs; separate routers; rate limits | Security tests on every route |
| IDOR across clients/organisations | Server derives actor/org; ownership joins; deny by default | Tenant-isolation integration tests |
| Passport/document disclosure | Private bucket, signed URL, encryption, audited access, no offline/AI | Key rotation and access-review runbooks |
| AI data exfiltration/prompt injection | Allowlisted projection and redaction; no documents/payment/passport fields; human approval | Provider DPA and adversarial tests |
| Webhook/payment forgery or replay | Raw-body signature verification, idempotency store, server verification | Paystack sandbox tests |
| Exchange-rate manipulation/staleness | Validated provider response, cached timestamp/status, override audit, no invented fallback | Dual-provider/alerting in finance phase |
| Lost/stolen offline device | Minimal allowlist, expiry, logout purge, no document cache, device/session revocation | Evaluate platform encryption before rollout |
| Staff account takeover | Access JWT verification, independent MFA, bounded/revocable sessions, least privilege, security events | Verify actual Access MFA/policy, hosted routing and recovery; review penetration-test scope |
| Formula/CSV injection in exports | Neutralise leading formula characters; explicit schemas | Export fixtures |
| Sensitive telemetry leakage | Field classification, logger redaction, analytics denylist | Automated scan and sampling review |

## AI sanitisation boundary

AI receives a purpose-built itinerary DTO containing destination, dates, party composition bands, accessibility/dietary preferences where consented, budget band and pacing. It excludes names when unnecessary, exact birth dates, addresses, passport/visa identifiers, document objects, payment data, private notes and authentication data. The sanitiser is tested before any model adapter is enabled. Generated content remains `draft`; only an authorised agent can publish an official itinerary.

## Offline allowlist

Allowed: approved itinerary projection and timestamp. Conditional: emergency contact after explicit client choice. Denied: passport/visa scans, identity fields, payment data, document URLs, internal notes, audit events, other clients, provider tokens and raw API responses.

## Website content security policy

`apps/travel-with-ease-web/public/_headers` holds the policy. After each build,
`scripts/security-headers.mjs` adds two things to the built copy:

- a hash for every script written into a page, so any other inline script is
  blocked; and
- the exact API origin from `PUBLIC_API_BASE_URL`.

Private proposals and travel packs carry a second, stricter policy that leaves
out analytics. Browsers apply both. The build stops if a header line passes the
2,000 characters Cloudflare Pages accepts. A new external script or service must
be added to `_headers`, or the browser will block it.

Do not edit pages after the build or turn on Cloudflare features that insert
inline scripts. Their code would not match a hash and would not run.
