# Dev ERP

Workspace package: `@faako/dev-erp`

Dev ERP is a fully live operational ERP in this repo with real operational data. It combines a Vite admin frontend with an Express and Prisma backend for organizations, projects, dashboards, rent management, accounting, invoicing, appointments, reporting, user access, alerts, email workflows, AI/productivity endpoints, and integrations.

## What Lives Here

- `src/`: React frontend, route shell, auth state, API client, pages, and utilities
- `backend/`: Express API, feature route slices, auth and capability middleware, jobs, email templates, and integration helpers
- `prisma/`: Prisma schema and migrations
- `.env.example`: source of truth for local and hosted environment variables

## Run It Locally

Install from the repo root first:

```bash
pnpm install
```

Start the full local app:

```bash
pnpm --filter @faako/dev-erp run dev:with-backend
```

This command runs `predeploy:local` before starting the local API and frontend:
Prisma is generated, pending development migrations are applied, and migration
status is checked before the long-running dev processes start.

Equivalent root shortcut:

```bash
pnpm run dev:dev-erp
```

Run only one side:

```bash
pnpm --filter @faako/dev-erp run dev:frontend
pnpm --filter @faako/dev-erp run server:dev
```

Typical local ports:

- frontend: `5173`
- backend: `8080`

Keep `VITE_API_BASE=""` in the untracked local `.env.development` file so Vite
proxies `/api` to `VITE_API_PROXY_TARGET`. A hosted `VITE_API_BASE` inherited
from `.env` bypasses the local proxy and requires that hosted API to allow the
localhost origin. Keep `AUTH_COOKIE_SAME_SITE=lax` and
`AUTH_COOKIE_SECURE=false` there as well so local HTTP can persist auth cookies.

## Current System Notes

- the frontend now follows the shared shell contract used across the repo, including shared sidebar widths, the edge collapse toggle, and mobile-safe topbar spacing
- the app shell now uses shared ERP topbar, page-content, mobile-bottom-nav, and status-badge wrappers from `@faako/ui` while keeping Dev ERP pages, routes, auth, notifications, offline banner, and business workflows app-owned
- shared form compat styling from `@faako/ui` covers `select`, `date`, `time`, and related controls so Safari and WebKit stay visually aligned
- Settings now uses low-risk shared ERP panel, panel-header, stack, form-field, form-action, action-bar, primary-action, and secondary-action wrappers from `@faako/ui`. The wrappers preserve existing class hooks where needed, so alert settings, Sync Review behavior, routes, API calls, auth, and storage behavior remain unchanged.
- System Health Phase 2 connects the Phase 1 enterprise UI to an authenticated, capability-gated monitoring backend. The server registry schedules bounded trusted checks, persists minimized results, manages incidents and dependencies, aggregates timelines/latency/uptime/health scores, and allows rate-limited audited administrator checks. The migration must be deployed manually before enabling `MONITORING_ENABLED`; provider targets and worker heartbeats remain server-only.
- System Health Phase 3 adds persisted alert rules/deduplication, controlled incident acknowledgement/assignment/notes/resolution/closure/reopening, structured timelines, encrypted in-app/email channels, ordered escalation, maintenance suppression, response/resolution targets, recovery delivery, unread notifications, and audited PDF/CSV exports. Apply the additive Phase 3 migration before deploying this code and keep `MONITORING_ALERTS_ENABLED=false` until one monitoring instance and its dedicated channel-encryption key are ready. WhatsApp and webhook providers remain deliberately disabled. See `docs/apps/dev-erp/system-health-phase3.md`.
- the backend is organized into focused vertical slices while `backend/server.js` owns runtime composition
- Dev ERP site/app monitoring now reads app metadata from `@faako/config` (`packages/config/src/monorepoApps/appRegistry.js`) instead of a local hardcoded site list. Every registered app workspace appears in monitoring. Hosted apps are checked with bounded concurrency, while System Starter and UI Workbench remain visible as `Not configured` until their optional hosted URLs are supplied. Dev ERP API monitoring is an API/System Status surface pointed at `https://api.dev.nanaabaackah.com` by default, not a website page. Existing legacy dashboard ids for `nana`, `reebs`, and `faako` are preserved.
- Root script `pnpm run monitoring:check` scans `apps/` and compares current app directories against the shared monorepo app registry without printing URLs or secrets. Run it when adding or renaming apps so Dev ERP monitoring metadata stays current. The latest run reported 10 registered app workspaces and 14 monitored app surfaces.
- `src/config/adminModules.js` contains the Dev ERP admin module registry for home, projects, dashboard, rent, appointments, customers/organizations, payments, reports, users, profile, and settings.
- `src/app/navigation.js` adapts that registry into the existing sidebar and mobile navigation, preserving current labels, links, module-access filtering, rent-only navigation, and legacy `/users -> /user-control` behavior. Frontend route guards now use the same module keys for restricted users, and the Dashboard skips Bookings/Accounting subpanels when the user does not have those modules.
- The Projects module is available at `/projects` behind the `projects` capability. It stores org-scoped personal and external projects, renders a Kanban board across backlog, scoping, active, review, and done stages, and supports drag/drop plus button-based stage movement.
- Job Searcher and Productivity modules have been retired from the runtime. Their dedicated frontend pages, job/AI routes, and server helper functions were removed; historical database records and their user-deletion cleanup remain intact. System Health AI diagnostics are unaffected.
- Module registry entries now carry `visibility` and `state` metadata. Hidden modules are ignored by navigation; disabled, internal, coming-soon, and experimental modules can render subtle visual badges/classes while preserving routes and existing page behavior.
- Module consolidation planning is documented in [docs/apps/dev-erp/module-consolidation-plan.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/module-consolidation-plan.md). It is planning-only and does not change routes, auth, schema, redirects, public access, or live workflows.
- Team consolidation remains pending for Dev ERP because User Control and Profile have different access assumptions. No Dev ERP navigation behavior was changed for this Team-only phase.
- Settings consolidation was reviewed and left unchanged for Dev ERP because `/settings` is the only current settings/config route. Reports now owns scheduled report-email configuration and manual sends only. System Health and Audit Logs are standalone Insights modules; the legacy `/api/reports/summary` compatibility route requires Audit Logs capability.
- Bookings/Rentals/Schedule consolidation was reviewed and left unchanged for Dev ERP because `/bookings` is already nested under Rent as Appointments, and no separate rentals or schedule route exists to safely group under a new Bookings module in this low-risk phase.
- Finance consolidation planning is documented in [docs/apps/dev-erp/finance-consolidation-plan.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/finance-consolidation-plan.md). It is planning-only and does not change accounting entries, invoices, rent payments, public invoice views, reports, backend capabilities, routes, APIs, migrations, or permissions.
- Paystack invoice and standalone payment links, verified settlement, receipts, and full refund reconciliation are implemented behind an explicit non-production test-mode gate. See [the original foundation plan](../../docs/apps/dev-erp/paystack-foundation-plan.md) and the merchant acceptance instructions below. Live payments, partial refunds, and automatic replacement of abandoned checkouts are not enabled.
- Dev ERP renders operational financial figures in GHS through app-owned display currency helpers. The backend can hydrate CAD->GHS from a server-side currency API using `CURRENCY_API_URL` and `CURRENCY_API_KEY`, then exposes the safe rate through `/api/currency/display-rate` for frontend dashboards, public invoice views, and browser PDFs. `CAD_TO_GHS_RATE` and `VITE_CAD_TO_GHS_RATE` remain non-secret fallbacks. Stored accounting entry currencies, tenant currencies, invoice currencies, form inputs, payment persistence, database schema, and Paystack planning remain unchanged.
- Proposal module planning and the Interactive Proposals commercial architecture are documented in [docs/apps/dev-erp/proposal-module-plan.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/proposal-module-plan.md). The existing document builder, legacy secure view/response flow, invoice `QUOTATION` records, and approved-proposal invoice-draft handoff remain compatible. The structured builder now includes a Faako-designed form-submission client combobox/manual proposal snapshot, configurable service/integration tiers with official-source metadata, automatic Website Development CMS and UI/UX inclusion, selected/configure states, and server-only summary/Scope & Delivery assistance limited to ten requests per user per UTC day. Provider-native charges remain separate from proposal-currency Faako fees and published versions preserve exact tier snapshots. Phase 5 identified the former cumulative invoice-payment endpoint, isolated PostgreSQL rehearsal, and Prisma advisories as release blockers; Phase 6 addresses the payment architecture in code but has not completed the database rehearsal. No invoice is issued or paid automatically, and no proposal or payment migration has been applied.
- Phase 6 payment integrity is documented in [payment-ledger-phase6.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/payment-ledger-phase6.md). Invoice receipts now have pending/verified/rejected/reversed workflow records, append-only postings, database idempotency/reference constraints, compensating reversals, reconciliation reporting, and derived invoice/Accounting projections. The additive migration has not been applied. Production remains **NOT READY** until the guarded disposable-PostgreSQL migration/concurrency harness passes, legacy reconciliation is reviewed, and the remaining Prisma/deepmerge release gate is resolved or accepted.
- Published structured proposals can now be emailed or re-emailed from the builder using a branded “Proposals By Nana” message and a fresh secure client link. Successful resends revoke older links; failed delivery leaves the prior link active. Delivery metadata is additive, idempotent, tenant-scoped, and never stores a raw token. All human-facing DEV ERP production email privately BCCs `DEFAULT_ADMIN_EMAIL`; non-production routing still uses `EMAIL_FORCE_TO`, and Trello email-to-board remains excluded.
- Faako Onboarding is available at `/faako-onboarding` for authenticated admins with the `faako-onboarding` module. It reads Faako Website onboarding and client setup submissions through `FAAKO_DATABASE_URL`, displays them in a filterable shared ERP table, and opens full wizard responses in a lightbox that hides unanswered fields/sections instead of showing placeholder `N/A` rows. The module supports internal status updates, notes, owner assignment when the Faako migration is applied, email delivery metadata, PDF-summary metadata, and an activity timeline. Public Faako Website form submission, PDF generation, duplicate-submit idempotency, and email delivery remain owned by Faako API.
- Finance grouping remains pending for Dev ERP. Accounting and Invoicing stay separate visible routes, Rent Payments stay under Rent, Reports stay under Reports, and public invoice views stay outside authenticated navigation until live workflow and capability behavior are reviewed.
- Accounting can now create persisted invoice drafts only from manual revenue entries. Expenses remain payables in Accounting and do not offer invoice creation. The handoff writes an `Invoice` and `InvoiceLineItem`, keeps `AccountingEntry.invoiceNumber` aligned, and opens the resulting draft in Invoicing for editing/sending.
- Rent payments, accounting paid state, invoices, public invoice links, report-adjacent finance behavior, missing dedicated receipt source of truth, and balance calculations are mapped in [docs/apps/dev-erp/order-payment-receipt-workflow-review.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/order-payment-receipt-workflow-review.md). This review is documentation-only and should be used before any shared payment/receipt/order runtime package work or before expanding `@faako/finance` beyond constants, helpers, and presentation utilities.
- `@faako/finance` is used for Dev ERP invoice balance/payment-status helpers and shared finance constants. GHS display conversion is app-owned in Dev ERP and does not change rent payment persistence, invoice persistence, accounting behavior, backend APIs, permissions, or database schema.
- Appointments now uses the app-native booking page and saved appointments rather than an external Google Calendar booking link. Clients select Google Meet, Zoom, WhatsApp call, or FaceTime. Staff can create appointments, attach provider-specific HTTPS joining links, and email the links via the existing server-side Resend sender (`APPOINTMENT_FROM_EMAIL` optional). Links are entered manually; automatic meeting creation through Zoom/Meet APIs is not implemented. Historical Google-synced appointment records are retained.
- `@faako/offline-sync` is used for the Dev ERP topbar online/offline indicator and queued new rent payment recording when the browser is offline. Queued rent payments are user/org scoped where possible and submit to the existing rent payment endpoint when connectivity returns; the server still owns auth, permissions, rent references, balance updates, notifications, accounting/report effects, and final payment records. Existing rent payment edits remain online-only. Dev ERP currently has no inventory adjustment surface wired for offline sync, and its Bookings/Appointments page remains online-only because the reviewed surface is calendar/settings/sync oriented rather than a safe manual booking create/update/status workflow.
- Dev ERP Settings includes the shared `SyncReviewPanel` from `@faako/offline-sync` for local Dev ERP queue visibility. Use it to review queued rent payment counts, failed/needs-review errors, retry by re-arming items for existing sync handlers, cancel local queue items, or mark locally reviewed items resolved. The panel shows summary metadata and last errors only, not raw queue payloads. No environment variables, setup steps, migrations, route changes, permission changes, or server workflow changes are required.
- The registry uses shared helpers from `@faako/config`; it has no required environment variables, setup steps, migrations, database impact, billing behavior, SaaS plan gating, or access-control enforcement changes.
- Optional monitoring URL overrides are available through `DEV_ERP_API_BASE_URL`, `DEV_API_BASE_URL`, `REEBS_PORTAL_BASE_URL`, `REEBS_API_BASE_URL`, `REEBS_BACKEND_BASE_URL`, `DEV_ERP_BASE_URL`, `STROANE_WEB_BASE_URL`, `STROANE_PORTAL_BASE_URL`, `STROANE_API_BASE_URL`, `STROANE_BACKEND_BASE_URL`, `APP_API_BASE_URL`, `VITE_API_BASE`, `VITE_BACKEND_BASE_URL`, `FAAKO_WEBSITE_BASE_URL`, `FAAKO_API_BASE_URL`, `FAAKO_API_URL`, `REEBS_WEBSITE_BASE_URL`, `BYNANA_PORTFOLIO_BASE_URL`, `FAAKO_ERP_BASE_URL`, `SYSTEM_STARTER_BASE_URL`, and `UI_WORKBENCH_BASE_URL`. If unset, public monitoring uses documented production/default URLs; Stroane API defaults to `https://api.stroanesolutions.com`; optional internal surfaces remain visible as `Not configured`. Dev ERP promotes API surfaces into System Status and keeps API/internal-only surfaces out of the website and portal page list. `SITE_STATUS_CONCURRENCY` bounds simultaneous page checks. External database checks are optional and use `REEBS_DATABASE_URL`, `FAAKO_DATABASE_URL`, and `STROANE_DATABASE_URL` when supplied; table discovery is used so a connected database with the wrong app schema is marked as an error rather than a healthy connection.
- The System Health route polls `/api/monitoring/summary` every 30 seconds while visible and retains its range and filters during refresh. Missing targets remain `Unknown`, not `Down`. Dashboard health summaries retain their existing source while sharing the Phase 1 block-timeline presentation. See `docs/apps/dev-erp/system-health-phase2.md` for API, scheduler, incident, dependency, security, and deployment details.
- `FAAKO_API_BASE_URL` or `FAAKO_API_URL` should point to a real Faako API deployment that serves `/health` as JSON. The public marketing website host currently serves SPA HTML for API-like paths, so Faako API remains `Not configured` until one of those API host env vars is supplied.
- Railway events in Audit Logs come from the Dev API webhook at `/api/webhooks/railway`, not from a direct Railway console-log stream. Set server-only `RAILWAY_WEBHOOK_SECRET` on Railway and configure the Railway project webhook to send that secret as `Authorization: Bearer <secret>`, `x-faako-webhook-secret`, `x-railway-webhook-secret`, `x-webhook-secret`, or `?secret=<secret>`. Audit Logs shows webhook configuration status and auto-refreshes the terminal-style log stream.
- Cross-app activity in Audit Logs comes from Dev ERP's own persisted API request trail and the app activity webhook at `/api/webhooks/app-activity`. Set server-only `APP_ACTIVITY_WEBHOOK_SECRET` on Dev ERP. Server-side monitored apps can forward sanitized events by setting `DEV_ERP_ACTIVITY_WEBHOOK_URL` to the Dev ERP endpoint and `DEV_ERP_ACTIVITY_WEBHOOK_SECRET` to the same secret. REEBS portal audit writes, Stroane API order/payment events, and Faako API signup intake now emit optional central activity events when those env values are configured. The endpoint accepts the secret as `Authorization: Bearer <secret>`, `x-app-activity-webhook-secret`, `x-faako-webhook-secret` or `x-webhook-secret`, never in the address, and strips secret-like metadata keys before saving.
- Shared app-mode helpers (`normal`, `degraded`, `read_only`, `maintenance`) and maintenance/read-only/degraded UI wrappers are available in `@faako/config` and `@faako/ui`, but Dev ERP has not wired them into runtime behavior yet. Do not rely on frontend mode banners for live-data protection; backend/API write guards are required before using maintenance or read-only mode during migrations or risky deployments.
- `AppUpdateNotice` from `@faako/ui` is mounted in the app shell, enabled in production, and testable locally with `VITE_ENABLE_APP_UPDATE_NOTICE=true`. It prompts for a user-controlled refresh when a newer deployed frontend bundle exists and must not replace backend maintenance/read-only controls for live data, migrations, auth, payments, reports, or other risky operational work.
- Known limitation: the registry now drives navigation metadata and frontend route access for restricted module users, but the registry is not yet the source of truth for backend capabilities or database-backed module toggles. Keep route guard mappings, capability routes, and dashboard cross-module panels in sync manually until org-level module config, permissions integration, SaaS plan gating, and grouped navigation are designed. The legacy Proposals flow has a token-based client-view, lightweight response MVP, audit logging, and invoice draft handoff. The structured proposal flow adds bounded AI wording assistance, immutable published versions, explicit Send/Resend email, and acceptance confirmation; digital signatures, server PDF rendering/storage, proposal-linked payment automation, staff/revision/reminder notifications, analytics, and expiry-management UI remain future work.
- Known limitation: shell placeholder support for offline/sync/notifications/org switching is structural only; live notification polling, auth, and backend capabilities remain unchanged. Offline rent support queues new payment records only and does not queue edits, invoices, accounting changes, reports, inventory adjustments, booking/calendar settings, Google Calendar sync, public-token actions, or broader production sync. The Settings Sync Review panel is visibility/recovery tooling; retry still relies on existing app sync paths and server validation.
- Known limitation: Dev ERP does not currently have a REEBS-style order/POS source of truth or dedicated immutable receipt flow in the reviewed paths. Future shared payment/receipt work must preserve rent payment, accounting, invoice, report, and public-token behavior.
- Testing notes: verify the two-column navigation and mobile drawer, role-filtered System Health published-app links, Bible Verse/Weather widgets, dashboard metrics, Settings Sync Review, Rent/Appointments access, in-app booking create/edit/conflict rejection, client platform preference, provider HTTPS link validation, failed/successful email sending and explicit resend, rent-only users, invoice lookup, currency display, offline rent queue, and legacy `/users` redirect.
- Shared ERP form foundation usage is presentation-only. Settings owns alert preference state, save/test handlers, API calls, auth/session handling, and local Sync Review behavior; do not migrate rent payments, invoices, user role/password changes, appointment settings, auth forms, or AI/productivity forms to shared wrappers without a separate workflow review.
- Shared ERP modal/action foundation usage is presentation-only. Settings uses shared action wrappers only; do not migrate Invoicing modals, rent payment actions, user role/password confirmations, appointment settings, auth/session modals, reports scheduling, AI/productivity actions, or Sync Review controls to shared modal/action wrappers without a separate workflow review.

## Database

Use `apps/dev-erp/.env.example` to create an untracked local env file such as `apps/dev-erp/.env.development`.

Common database commands:

```bash
pnpm --filter @faako/dev-erp run db:generate
pnpm --filter @faako/dev-erp run db:status:dev
pnpm --filter @faako/dev-erp run db:deploy:dev
pnpm --filter @faako/dev-erp run db:migrate:dev -- --name <migration-name>
pnpm --filter @faako/dev-erp run db:studio
pnpm --filter @faako/dev-erp run predeploy:local
```

Important safeguards:

- `APP_ENV` selects the environment-specific database flow
- `ENFORCE_DATABASE_ISOLATION=true` helps block local work from writing to production data
- `VITE_*` values are browser-visible and must not contain secrets
- `OAUTH_TOKEN_ENCRYPTION_KEY` is required when Google Calendar integration is enabled
- Paystack test-mode configuration is documented in `.env.example`. Only the `DEV_ERP_PAYSTACK_*` values activate the payment routes; legacy foundation placeholders do not. Keep all secrets server-side.
- `FAAKO_DATABASE_URL` is required for the internal Faako Onboarding module. Apply the Faako API migration before using owner/status/notes/timeline/email/PDF metadata from Dev ERP.
- `APP_ACTIVITY_WEBHOOK_SECRET` is required before external monitored apps can report sanitized activity into Audit Logs. Emitting apps should use server-only `DEV_ERP_ACTIVITY_WEBHOOK_URL` and `DEV_ERP_ACTIVITY_WEBHOOK_SECRET`; do not expose these values through `VITE_*` or public frontend code.
- Dev ERP is production-sensitive. Treat auth, API permissions, operational records, rent/payment records, customer/client data, reports, environment variables, database migrations, email workflows, and AI/productivity endpoints as live-data risk areas.

## Paystack Merchant Acceptance

Do not enable this on the production service or its database. Use a disposable local PostgreSQL database and an isolated non-production API with a controlled HTTPS callback/webhook address. Do not change the production runtime to development to bypass the guard. Check both NODE_ENV and APP_ENV, and ensure the selected database cannot reference production. Test records must be synthetic.

1. Apply migrations to the isolated database. Run the normal Dev ERP checks, including the payment PostgreSQL tests against a disposable loopback database and the Playwright browser suite.
2. Set DEV_ERP_PAYSTACK_ENABLED=true, DEV_ERP_PAYSTACK_SECRET_KEY to the merchant's test secret key (sk_test_ prefix), DEV_ERP_PAYSTACK_WEBHOOK_SECRET to the test-mode webhook signing secret (whsec_ prefix), and DEV_ERP_PAYSTACK_CALLBACK_URL to the HTTPS test API origin followed by /api/public/paystack/callback. Keep DEV_ERP_PAYSTACK_RECEIPT_EMAIL_ENABLED=false initially.
3. In the Paystack dashboard's test mode, configure the test webhook URL to the same HTTPS origin followed by /api/webhooks/paystack. Do not change the live webhook configuration. The webhook validates Paystack's timestamped signature over the raw body and rejects signatures outside the five-minute tolerance. The legacy test-key signature is accepted only when Paystack does not send the current header.
4. Sign in as an authorized test admin. Generate a GHS invoice link, pay a partial amount with an official Paystack test payment method, and confirm the ledger, balance and dated accounting records. Repeat verification and verify that a second posting is not created. Complete the remaining balance.
5. Repeat for a standalone request. Test an incomplete payment and an interrupted request. Confirm existing links and references remain recoverable and that a new idempotency key cannot create an identical outstanding request.
6. Enable receipt emails only after confirming that the non-production email delivery policy routes exclusively to approved test recipients. Verify one receipt, its amount/reference, and duplicate prevention.
7. Initiate a full refund in the Paystack test dashboard, then reconcile using its refund ID in Dev ERP. Verify that pending refunds do not change balances and that a processed, matched refund posts exactly one negative movement on the actual refund date. Partial refunds and automatic replacement of abandoned links remain unsupported.
8. Record results, screenshots, and any unresolved provider behavior without including credentials, then disable the test flags when finished.

The test-mode feature gate must remain in place until separate live-payment acceptance and activation are approved. A passing mocked browser suite is not proof of merchant acceptance.

## Auth And API

- the frontend boots from `/api/auth/session`
- session state is cookie-based rather than browser-readable token storage
- access sessions use a short-lived server JWT; the shared API client retries once through `/api/auth/refresh` before signing out when the access cookie expires
- backend access is enforced by capability middleware and organization scoping, not only by frontend route visibility
- the shared API client in `src/api/client.ts` handles credentials, CSRF headers, JSON parsing, and normalized API errors
- the current hosted frontend can call the Railway API URL directly through `VITE_API_BASE`, for example `https://app-production.up.railway.app`. For that split-site setup, configure Railway with `AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`, and a narrow `CORS_ORIGINS` allow-list containing the exact frontend origin. Safari blocks third-party cookies by default, so use a same-site custom Railway API hostname such as `https://api.dev.example.com` when Safari login persistence is required; register that custom domain on Railway, point its DNS CNAME to Railway's provided target rather than Cloudflare Pages, and use `AUTH_COOKIE_SAME_SITE=lax`.
- login verifies `/api/auth/session` before opening the dashboard. If the browser rejects the HttpOnly API cookie, the login page now stays in place with a safe session error instead of issuing a burst of unauthorized dashboard requests.
- login, `/api/auth/session`, and refresh responses return the matching CSRF token for browser session storage while unsafe business writes still validate the CSRF cookie/header pair. `/api/auth/refresh` is intentionally recovery-only: it validates and rotates the path-scoped HttpOnly refresh token after the CORS allow-list has accepted the browser origin, allowing a reopened browser session to recover when its prior `sessionStorage` CSRF token is gone.
- shared security headers run before the existing 1 MB JSON body parser, so normal API responses and malformed or oversized JSON errors receive the same browser security-header baseline.

## Projects Foundation

Projects are organization-scoped records owned by Dev ERP. The current foundation supports personal and external projects through the authenticated `/api/projects` collection and `/api/projects/:id` detail routes. `GET` lists active projects, `POST` creates a project, and `PATCH` updates project data, stage, or archive state. Archived records remain stored in the same `Project` table and are excluded from active lists unless `includeArchived=true` is explicitly requested. Direct detail reads remain available for an archived project when the authenticated user still has organization access.

The additive `20260716000000_add_project_foundation_fields` migration introduced:

- `startDate`: optional project start date
- `progressPercent`: integer percentage with a default of `0`
- `health`: `ProjectHealth` value with a default of `ON_TRACK`

Supported health values are `ON_TRACK` (On track), `AT_RISK` (At risk), and `BLOCKED` (Blocked). Progress must be a whole number from 0 through 100. Start and due dates must be valid dates or null, and the start date cannot be later than the due date. Existing title, project type, stage, priority, currency, budget, and organization rules continue to apply. Ownership is resolved server-side; the current interface intentionally does not expose an Owner field because this installation uses one project owner.

The Projects interface provides create/edit forms, a responsive Kanban overview, health pills, progress bars, clickable project cards, a single project overview page, server-side search by title or client, combined stage/priority/health/type filters, and archive/restore actions from project details. Archive requests are reversible and idempotent: archiving an already archived project preserves its original archive timestamp. Authentication, the `projects` capability, CSRF checks for writes, and organization scoping continue to be enforced by the backend.

The internal `ProjectTask` persistence foundation and backend are available through nested, authenticated `/api/projects/:projectId/tasks` routes. The backend supports create, active list, detail, update, focused status changes, and reversible archive operations. Every task lookup is anchored to an organization-scoped parent project; assignees must belong to that project organization. Task status and priority values, optional start/due dates, and date ordering are validated. Moving a task to `DONE` sets `completedAt`, reopening it clears `completedAt`, and archived tasks are excluded from active lists and remain read-only except for restoration. Project details include responsive list and six-column board views backed by the same task state, with create/edit forms, status controls, priority and assignee display, start/due dates, archive actions, and loading/error/empty states. Board status moves save through the existing task status API and return to the previous column with a visible error if saving fails. The project detail timeline reuses the existing organization-scoped audit store and exposes the latest 50 project activity entries through `/api/projects/:projectId/activity`. It records project creation, updates, and archive actions plus task creation, updates, assignment, status changes, completion, reopening, and archive actions with actor, task reference, timestamp, and limited change metadata. Activity starts with changes made after this feature is deployed; earlier project history is not backfilled.

The Projects module uses Trello email-to-board delivery. Configure `TRELLO_EMAIL_TO_BOARD_ADDRESS` and `RESEND_API_KEY` only on the server; the private board address, Trello API keys, and tokens are never collected or returned by the frontend. New Dev ERP tasks are emailed once to the Trello board/list selected in Trello's email settings. Successful delivery and bounded errors are stored on the Dev ERP task, and failed deliveries have retry controls. Later task edits remain in Dev ERP and are not re-emailed, which prevents duplicate Trello cards. This is intentionally a one-way integration; card URLs, list moves, and Trello-to-Dev-ERP updates require a future server-side OAuth integration. Dev ERP remains the source of truth.

Current limitations: task movement uses accessible status controls rather than drag-and-drop, and the Projects module still does not include milestones, files, comments, financial tracking beyond the existing budget fields, saved task views, reporting, or permanent project or task deletion. Archived projects do not yet have a dedicated archive browser; they can be restored from their detail URL or managed through the scoped API.

Projects foundation coverage includes form payloads and validation, backend field normalization and serialization, access-scope construction, filters and search, archive safety, capability routing, create/update/list/detail browser workflows, active-list archive behavior, archived-detail access, restore behavior, and mobile filter layout.

## Projects Foundation

Projects are organization-scoped records owned by Dev ERP. The current foundation supports personal and external projects through the authenticated `/api/projects` collection and `/api/projects/:id` detail routes. `GET` lists active projects, `POST` creates a project, and `PATCH` updates project data, stage, or archive state. Archived records remain stored in the same `Project` table and are excluded from active lists unless `includeArchived=true` is explicitly requested. Direct detail reads remain available for an archived project when the authenticated user still has organization access.

The additive `20260716000000_add_project_foundation_fields` migration introduced:

- `startDate`: optional project start date
- `progressPercent`: integer percentage with a default of `0`
- `health`: `ProjectHealth` value with a default of `ON_TRACK`

Supported health values are `ON_TRACK` (On track), `AT_RISK` (At risk), and `BLOCKED` (Blocked). Progress must be a whole number from 0 through 100. Start and due dates must be valid dates or null, and the start date cannot be later than the due date. Existing title, project type, stage, priority, currency, budget, and organization rules continue to apply. Ownership is resolved server-side; the current interface intentionally does not expose an Owner field because this installation uses one project owner.

The Projects interface provides create/edit forms, a responsive Kanban overview, health pills, progress bars, clickable project cards, a single project overview page, server-side search by title or client, combined stage/priority/health/type filters, and archive/restore actions from project details. Archive requests are reversible and idempotent: archiving an already archived project preserves its original archive timestamp. Authentication, the `projects` capability, CSRF checks for writes, and organization scoping continue to be enforced by the backend.

The internal `ProjectTask` persistence foundation and backend are available through nested, authenticated `/api/projects/:projectId/tasks` routes. The backend supports create, active list, detail, update, focused status changes, and reversible archive operations. Every task lookup is anchored to an organization-scoped parent project; assignees must belong to that project organization. Task status and priority values, optional start/due dates, and date ordering are validated. Moving a task to `DONE` sets `completedAt`, reopening it clears `completedAt`, and archived tasks are excluded from active lists and remain read-only except for restoration. Project details include responsive list and six-column board views backed by the same task state, with create/edit forms, status controls, priority and assignee display, start/due dates, archive actions, and loading/error/empty states. Board status moves save through the existing task status API and return to the previous column with a visible error if saving fails. The project detail timeline reuses the existing organization-scoped audit store and exposes the latest 50 project activity entries through `/api/projects/:projectId/activity`. It records project creation, updates, and archive actions plus task creation, updates, assignment, status changes, completion, reopening, and archive actions with actor, task reference, timestamp, and limited change metadata. Activity starts with changes made after this feature is deployed; earlier project history is not backfilled.

The Projects module uses Trello email-to-board delivery. Configure `TRELLO_EMAIL_TO_BOARD_ADDRESS` and `RESEND_API_KEY` only on the server; the private board address, Trello API keys, and tokens are never collected or returned by the frontend. New Dev ERP tasks are emailed once to the Trello board/list selected in Trello's email settings. Successful delivery and bounded errors are stored on the Dev ERP task, and failed deliveries have retry controls. Later task edits remain in Dev ERP and are not re-emailed, which prevents duplicate Trello cards. This is intentionally a one-way integration; card URLs, list moves, and Trello-to-Dev-ERP updates require a future server-side OAuth integration. Dev ERP remains the source of truth.

Current limitations: task movement uses accessible status controls rather than drag-and-drop, and the Projects module still does not include milestones, files, comments, financial tracking beyond the existing budget fields, saved task views, reporting, or permanent project or task deletion. Archived projects do not yet have a dedicated archive browser; they can be restored from their detail URL or managed through the scoped API.

Projects foundation coverage includes form payloads and validation, backend field normalization and serialization, access-scope construction, filters and search, archive safety, capability routing, create/update/list/detail browser workflows, active-list archive behavior, archived-detail access, restore behavior, and mobile filter layout.

## Invoice Payment Tracking

Invoice records now persist `paidAmount`, derive `balanceDue`, and present `unpaid`, `part_paid`, `paid`, or `overpaid` status without introducing an external payment ledger. Apply the additive production migration before deploying the updated backend:

```bash
pnpm --filter @faako/dev-erp run db:deploy:prod
```

## Verify Changes

```bash
pnpm --filter @faako/dev-erp run test
pnpm --filter @faako/dev-erp run test:e2e
pnpm run monitoring:check
pnpm --filter @faako/dev-erp run typecheck
pnpm --filter @faako/dev-erp run build
```

## Deployment

The static frontend currently deploys through Cloudflare Pages with:

```bash
pnpm --filter @faako/dev-erp run build
```

The publish folder is `apps/dev-erp/dist`. Set Cloudflare Pages `VITE_API_BASE` explicitly to the deployed Railway API URL. For a same-site API hostname, add the custom domain to the Railway backend first, then point its DNS CNAME to Railway's provided target. Do not map the API hostname to the Cloudflare Pages frontend.

The backend deploys separately through Railway. The live service uses Railpack with explicit command overrides. The backend does not serve the frontend bundle. At the next approved release, configure the existing scripts as follows:

| Railway phase | Command |
| --- | --- |
| Build | `pnpm --filter @faako/dev-erp run db:generate` |
| Pre-deploy | `pnpm --filter @faako/dev-erp run db:deploy:prod` |
| Start | `pnpm --filter @faako/dev-erp run server:prod` |

Generate Prisma during build, deploy migrations against the intended database before starting the new API, and start the API without repeating the build or migration. Keep the existing Cloudflare Pages build unchanged until its independent build verification is complete. Do not provide database credentials to Cloudflare or cache authenticated API responses at the edge.

The root `nixpacks.toml` and workspace launcher remain compatible with standalone installations. The existing `start` script includes migration and client generation intentionally for standalone deployments without a pre-deploy phase; do not use it in the split Railway configuration above.

Before changing live Railway commands, verify the backend-only build artifact, the migration against a disposable PostgreSQL database, the target environment, API health, authentication and payment flows, and rollback to the previously successful deployment. Keep the current production settings until the release is explicitly approved. No production configuration change is implied by this runbook.

### Database resource limits

The API uses a primary PostgreSQL pool (default maximum 10 connections) and optional REEBS, Faako and Stroane pools (default maximum 2 connections each). The pool maximums and connection/idle timeouts are configurable using the existing `.env.example` names. These are per-process ceilings, not reserved connections. Verify authentication, concurrent writes, reports and integration reads under load before reducing the primary limit.

The 2026-12-08 read-only production index review found the following:

- `HealthCheck_serviceId_startedAt_idx`: heavily used; retain for time-bounded monitoring queries.
- `HealthCheck_status_startedAt_idx`: approximately 74 MB with zero recorded scans. Candidate for removal only after representative query-plan validation on a disposable PostgreSQL database and release approval.
- `AlertEvent_deduplicationKey_key`: unique; retain regardless of scan count to preserve delivery deduplication.
- Notification and incident indexes: reassess after the new inbox, retention and monitoring queries are deployed and measured. Do not remove based on a single usage snapshot.

Do not run index drops, blanket reindexing, full vacuum, or production pool reconfiguration as part of this branch. Validate query plans, retention and migration safety first. The live index snapshot lacks statement-level statistics, so zero recorded scans alone does not establish that an index is unnecessary.

## More Detail

- [module-consolidation-plan.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/module-consolidation-plan.md)
- [finance-consolidation-plan.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/finance-consolidation-plan.md)
- [order-payment-receipt-workflow-review.md](/Users/Nana/Desktop/Developer/faako-system/docs/apps/dev-erp/order-payment-receipt-workflow-review.md)

### DEV ERP modernization: native appointments and visual layout (2026-11-14)

- Feature branch: `feature/dev-erp-native-appointment-meetings-20261114`; targets `develop` in PR #176.
- Layout: Faako theme tokens, quick-access icon rail, full module sidebar, global navigation command search, notification indicator, desktop dashboard refinements, responsive mobile navigation, and an expandable System Health submenu. Published-app links come from the monorepo monitoring registry and use actual configured HTTPS deployment origins; unconfigured app entries are hidden from the submenu.
- Dashboard: retains live Bible Verse and Weather providers. Finance and monitoring metrics remain app-owned; no new financial calculations were introduced.
- Appointments: `/book/:orgSlug` remains the public client page; the staff `/bookings` page now offers native scheduling, the appointment list, and a meeting-link detail drawer. No Google Calendar connection is required for new appointments. The database migration `20261114143000_booking_meeting_platform_and_delivery` adds provider and delivery metadata without dropping historical rows.
- Provider links: Google Meet (`meet.google.com`), Zoom (`zoom.us` subdomains), WhatsApp call (`call.whatsapp.com`), and FaceTime (`facetime.apple.com`) links are manually attached and validated before staff-triggered email sending. The server uses existing authenticated/CSRF-protected booking API capabilities. This does **not** provision Zoom or Google Meet conferences automatically.
- Operational prerequisites: apply the additive Prisma migration, configure an authorized Resend sender (`APPOINTMENT_FROM_EMAIL` or existing alert sender), verify routing of non-production email, and run hosted UAT. Provider link email acknowledgements reflect successful provider acceptance, not guaranteed inbox placement.
- Cleanup: removed Job Searcher and Productivity UI/runtime endpoints. Existing productivity data/models are retained for migration safety and account-deletion cleanup; no records are dropped as part of this UI change.
- Not ready to merge to production without migration rehearsal, CI checks, and authenticated/public appointment UAT.
