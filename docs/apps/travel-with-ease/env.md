# Travel With Ease environment contract

## 2026-11-01 — Native enquiry verification

Cloudflare Pages builds use PUBLIC_TURNSTILE_SITE_KEY; the matching Railway API
uses server-only TWE_TURNSTILE_SECRET_KEY. Use separate staging/production widget
pairs. Hosted enquiries fail closed if verification is missing; staff login and
health remain independent. Local dev uses the loopback proxy and does not load
hosted widgets. See [configuration and contract](./turnstile-and-enquiry-intake.md).

> Reviewed 2026-11-01 against executable configuration and example files. See
> [current implementation and hosted evidence](./completion-status-2026-11-01.md).
> Synthetic workspaces were retired in the repository cleanup. Browser tests
> use isolated HTTP fixtures; deployed applications always use real authentication.

> Implementation update, 2026-10-25: [hosted startup correction](./hosted-startup-2026-10-25.md)
> supersedes the production API blanket block and startup release-SHA requirement
> below. Both hosted API environments require verified persistence and Access;
> SHA remains mandatory for publishing. Worker and live-acceptance gates remain.

Current startup and environment decisions: [readiness check](./readiness-check.md),
[staging activation](./staging-activation-2026-10-24.md) and [portal hosting](./portal-hosting-preparation-2026-10-23.md).
The hosted default is the embedded CMS on the API's protected portal hostname.
`TWE_PORTAL_API_ORIGIN` applies only to the optional separate portal proxy process;
it is not required for inline hosting. Hosted `VITE_API_BASE_URL` must be **empty**.

Placeholders only; never commit values.

2026-10-23: executable staff authentication now uses `TWE_AUTH_MODE`,
`TWE_ACCESS_TEAM_DOMAIN`, `TWE_ACCESS_AUDIENCE` and `TWE_PORTAL_ORIGIN`.
`TWE_AUTH_MODE` must be `cloudflare_access`; nonempty historical `TWE_OIDC_*`
settings are rejected. Production and staging must use distinct Access applications.
The user confirmed the supplied AUD is **production**, not staging; private `.env`
files were not edited. See [setup and release gates](./access-platform-admin-2026-10-23.md).
The historical OIDC inventory below is not an active deployment contract.

## Required environment separation

| Concern | Local | Staging | Production |
| --- | --- | --- | --- |
| Website / portal / API | Local processes | Dedicated non-production deployments and origins | Approved live deployments and origins |
| Database | Isolated local/test data | Independent PostgreSQL and database credentials; synthetic data only | Independent PostgreSQL and least-privilege credentials |
| Storage / secrets | Development-only resources | Dedicated buckets, provider credentials and access policies; no production access | Independent media/private backup storage and server secrets |
| Email | Mock or capture sink | Sink or enforced recipient allowlist; no customer delivery | Approved sender and monitored delivery |
| Discovery / access | Local access | Review access restriction plus environment-specific `noindex`/`X-Robots-Tag`; no production sitemap submission | Approved canonical origin, robots and sitemap; protected staff portal |
| Purpose | Debugging and automated tests | Client review, integration and release acceptance | Approved live service, monitoring, backups and controlled rollback |

Never copy production customer records into local or staging. Staging identities must not be able to read production databases, objects or secrets. A different URL alone is not isolation. Robots directives are discovery controls, not access control. Verify the deployed HTML/headers and build-time frontend API origins independently in each environment.

**Current implementation (reviewed 2026-11-01):** runtime configuration validates development/test/staging/production and rejects unknown modes. Both hosted API environments require verified persistence, tenant identity, migration inventory and Access settings. PostgreSQL's detected major version is diagnostic, not an exact version gate. Publication/notification worker executables remain locally gated. Web indexing requires both `PUBLIC_APP_ENV=production` and `PUBLIC_SITE_INDEXABLE=true`; default/staging builds are noindex with no sitemap. See the [current readiness check](./readiness-check.md) and [operations](./staging-operations.md).

Production readiness additionally requires monitoring/alert ownership, encrypted backups with restore evidence, approved migrations, recorded previous artifacts and rollback/forward-fix instructions. The branch-to-environment recommendation and release gates are in [design-engineering-standard.md](./design-engineering-standard.md#environments-git-and-deployment). No hosted resources or external deployment hooks were verified or changed by this alignment.

## Configuration inventory

The table records current/future variable names, not implemented capabilities. Public origins, API URLs, exact allowed origins and database credentials are required independently for both deployed environments once supported. Future payment/AI/currency capabilities remain subject to the October scope exclusions; their presence here does not approve launch use. The approved exception is [website display-only currency conversion](./display-currency-2026-11-06.md), which does not enable payments, invoicing or quote conversion.

| Variable | Consumer | Required | Secret | Purpose |
| --- | --- | --- | --- | --- |
| `PUBLIC_SITE_URL` | Web build | Production | No | Canonical public origin |
| `PUBLIC_API_BASE_URL` | Web browser | Production | No | Public API origin |
| `VITE_API_BASE_URL` | Portal browser | Local optional; hosted must be empty | No | Local dev API only; hosted portal uses same-origin proxy |
| `PORT` | API | No | No | Listen port |
| `APP_ENV` | API | Yes | No | Validated modes; both hosted environments require verified startup preflight |
| `ALLOWED_ORIGINS` | API | Hosted | No | Comma-separated exact HTTPS allowed origins; include the configured portal origin |
| `TWE_TRUST_PROXY_HOPS` | API | Hosted | No | `0` (default), `1` or `2`. Number of trusted reverse-proxy hops that append `X-Forwarded-For`. Set the verified hosted value (Railway edge = `1`; add one only for a verified extra proxy). At `0` every client appears to come from the proxy address, so address-based limits become shared. Client proposal/pack routes are limited per private link first, with an address ceiling of ten times the per-link quota. |
| `DATABASE_URL` | API | Production | Yes | PostgreSQL connection URL |
| `TWE_MIGRATION_DATABASE_URL` | Migration CLI | PostgreSQL setup | Yes | Separate migration-role connection URL |
| `TWE_ORGANISATION_ID` | API / migrations | PostgreSQL mode | No | Server-owned UUID; must match persisted DB identity |
| `TWE_DATABASE_TLS` | API / migrations | No | No | Omit in Railway; verified TLS is the default. `require` is an equivalent explicit setting; `disable` is loopback development/test only. |
| `TWE_DATABASE_CA` | API / migrations | Usually no | Yes | Omit when Node trusts the Railway certificate chain. If provider evidence proves a private CA is required, store one complete public CA PEM with real line breaks. |
| `TWE_PROMOTION_ACTOR_ID` | One-time production content import | Initial launch only | No | Existing active production Owner/Superadmin who authorises the audited import; never copied from staging. |
| `TWE_TEST_DATABASE_URL` | Integration tests only | test:db | Yes | Disposable loopback twe_test_* database |
| `TWE_LOCAL_DATA_FILE` | API | Development only | No | Local Phase 1 repository file |
| `TWE_TEST_PG_BIN` | Isolated test runner | test:db:isolated | No | Absolute supported local PostgreSQL bin directory; runner never consumes an application DB URL |
| `EXCHANGE_RATE_API_BASE_URL` | API | No | No | Normally omit; automatic open/keyed defaults. Keyed override is prefix before /{key}/latest/{baseCurrency}; see display-currency runbook. |
| `EXCHANGE_RATE_API_KEY` | API | Provider-dependent | Yes | Server-only provider credential |
| `EXCHANGE_RATE_CACHE_TTL_SECONDS` | API | No | No | Fresh cache duration |
| `EXCHANGE_RATE_TIMEOUT_MS` | API | No | No | Provider request timeout |
| `FIELD_ENCRYPTION_KEY_V1` | Future API | Before sensitive fields | Yes | Versioned application encryption key |
| `PRIVATE_DOCUMENT_BUCKET` | Future API | Before documents | No | Private object bucket name |
| `PAYSTACK_SECRET_KEY` | Future API | Before payments | Yes | Server initialise/verify/webhooks |
| `PAYSTACK_PUBLIC_KEY` | Payment UI | Before payments | No | Paystack client bootstrap only |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_APP_SECRET` | Future API | Before WhatsApp | Yes | Messaging/webhook verification |
| `AI_PROVIDER_API_KEY` | Future API | Before AI | Yes | Sanitised draft-generation requests |

Only variables intentionally prefixed `PUBLIC_` or `VITE_` enter browser builds. Provider secrets are API-only.

`DATABASE_URL` and `TWE_MIGRATION_DATABASE_URL` may use Railway's redundant
`?sslmode=require`; the API removes that option before passing an explicit
`rejectUnauthorized: true` TLS configuration to `pg`. Other URL options remain
forbidden because `pg` connection-string parsing can override explicit TLS
settings. Never use `no-verify`, `rejectUnauthorized=false`, or global Node TLS
bypasses.

Additional implemented names (values belong in provider secret stores):

- Staff/Access: `TWE_AUTH_MODE=cloudflare_access`, `TWE_ACCESS_TEAM_DOMAIN`,
  `TWE_ACCESS_AUDIENCE`, `TWE_PORTAL_ORIGIN`; production and staging use
  different Access applications/AUDs. `TWE_PORTAL_API_ORIGIN` is a **portal
  process-only** upstream setting and never belongs in a browser bundle.
  Historical `TWE_OIDC_*` variables are **not** the current executable staff
  authentication contract and nonempty legacy values are rejected.
- Media: `TWE_R2_ACCOUNT_ID`, `TWE_R2_PRIVATE_BUCKET`,
  `TWE_R2_ACCESS_KEY_ID`, `TWE_R2_SECRET_ACCESS_KEY` (credentials secret).
  Approved Drive import uses independent server-only
  `TWE_GOOGLE_SERVICE_ACCOUNT_JSON` (secret) and
  `TWE_GOOGLE_DRIVE_MEDIA_FOLDER_ID`; see [Drive/R2 setup](./drive-r2-sync.md).
- Migration predeploy: `TWE_MIGRATION_APPROVED_ENV` must match `APP_ENV`;
  `TWE_DB_INITIALISE` is for reviewed first-time setup only, with
  `TWE_ORGANISATION_NAME`. Keep runtime and migration identities separate.
- Activation: optional exact verified `TWE_SETUP_OPERATOR_SUBJECT` authorises
  initial setup within the configured Access issuer/audience, not an email match.
  Remove it after initial Owner activation; see [onboarding](./workspace-onboarding.md).
- Notification worker: `TWE_RESEND_API_KEY` (secret), `TWE_EMAIL_FROM`, `APP_ENV`.
  Development/staging sends only to testing@travelwitheasegh.com; production
  acknowledges the saved customer and sends a separate staff notification to
  notifications@travelwitheasegh.com.
  `TWE_EMAIL_RECIPIENT` and `TWE_EMAIL_TEST_RECIPIENTS` are obsolete and ignored.
  `TWE_PORTAL_ORIGIN` remains required for authentication, not acknowledgement mail.
- Resend delivery events: `TWE_RESEND_WEBHOOK_SECRET` is a server-only,
  environment-specific signing secret. Staging and production require separate
  Resend webhook registrations at
  `https://staging-api.travelwitheasegh.com/api/webhooks/resend` and
  `https://api.travelwitheasegh.com/api/webhooks/resend`. The implemented handler
  verifies the exact raw body and Svix ID/timestamp/signature headers before
  parsing, bounds signature freshness to five minutes and stores idempotent,
  append-only delivery events. Subscribe only to sent, delivered, delayed,
  bounced, failed, suppressed and complained events for v1.1.0; open/click
  tracking remains off. A valid event whose provider message has not yet been
  committed returns a temporary failure so Resend retries it; there is no polling.
- Progressive enquiry: `TWE_ENQUIRY_CONTINUATION_SECRET` is an environment-specific,
  server-only base64url secret containing at least 32 random bytes. The API and
  notification worker use it to sign and verify 14-day questionnaire links.
  `TWE_PUBLIC_SITE_ORIGIN` supplies the exact environment origin. Never expose the
  secret through `PUBLIC_`/`VITE_`, logs, email template editing or browser bundles.
- Data retention: `TWE_RETENTION_ENABLED` (`true` or unset), set on the
  notification worker (and the API, so the CMS shows "On"). Unset, the daily run
  only counts. Set it per environment only after checking the counts on staging
  and taking a backup; anonymising can't be undone. See
  [data-retention.md](data-retention.md). The existing
  `TWE_VERIFICATION_RETENTION_ENABLED` still controls verification-code clean-up.
- Post-trip feedback (v1.1.0): `TWE_FEEDBACK_ENABLED` (`true` or unset) and
  `TWE_FEEDBACK_LINK_SECRET`, set on both the API and the notification worker.
  The secret is server-only, exactly 43 base64url characters (32 random bytes,
  e.g. `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`), different in
  staging and production, and must not reuse the proposal, enquiry or invitation
  secrets; startup fails if it does. Without both variables the feature is off and
  its routes are not mounted. Switching it on still sends nothing until an Owner or
  Superadmin enables automatic requests in Feedback & Reviews settings, and only
  trips ending after that moment are included. Staging and other non-production
  environments send every feedback email to the staging test mailbox.
- Automatic trip completion: `TWE_TRIP_AUTOCOMPLETE_ENABLED` (`true` or unset),
  set per environment on the notification worker (which runs it) and the API
  (which only reports it in Closeout settings). Unset, the worker counts overdue
  trips once a day and changes nothing. Needs migrations 053 and 054. Owner
  closeout summaries use the existing staff email sender and go to the test
  mailbox outside production. See
  [trip-lifecycle-closeout.md](trip-lifecycle-closeout.md).
- Publication: Railway injects `RAILWAY_GIT_COMMIT_SHA` into Git-linked API/worker services; no manual `TWE_RELEASE_SHA` is required. Keep both services deployed from the same reviewed commit. Configure `TWE_PUBLIC_SITE_ORIGIN` and `TWE_PUBLIC_API_ORIGIN`. Build CLI sets private local `TWE_CONTENT_SNAPSHOT`,
  `TWE_BUILD_PUBLIC_DIR`, `TWE_BUILD_OUT_DIR`; never accept these from public API input.
- Web: `PUBLIC_APP_ENV`, `PUBLIC_SITE_INDEXABLE`; production indexing is explicit.

`TWE_AGENT_API_TOKEN` is no longer consumed by normal server startup or the portal.
Legacy factory-only compatibility tests do not constitute a deployed auth mode.
## Historical staff-assistance settings (retired)

`TWE_OIDC_RECOVERY_URL` and `TWE_OIDC_REGISTRATION_URL` belonged to the earlier
OIDC-provider design. Do not add them to current Access hosting configuration or
require them for launch. Staff onboarding, MFA recovery and disabled-account
operations follow the [Cloudflare Access runbook](./access-platform-admin-2026-10-23.md).
