# Dev ERP Pre-Deploy Checklist

## App affected

- Confirm the deploy includes `apps/dev-erp` only, or list every shared package/app also affected.

## Environment affected

- Identify local, development, staging, or production.
- Confirm frontend host, backend host, database, and `APP_ENV`.
- Treat live Dev ERP environments as production-sensitive because they contain real operational data.

## Auth and roles

- Verify login, session boot, logout, CSRF, roles/capabilities, and organization scoping.
- Confirm frontend route visibility matches backend enforcement.
- For the current direct Railway API deployment, set `AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`, and an exact HTTPS frontend origin in `CORS_ORIGINS`.
- Confirm frontend `VITE_API_BASE` points to the deployed Railway API origin, then smoke-test login, refresh after the access token expires, browser reopen recovery, and an authenticated module request.
- A same-site Railway custom API hostname such as `api.dev.example.com` is required when reliable Safari login persistence is needed because Safari blocks third-party cookies by default. Register the hostname on Railway, point its DNS CNAME to Railway's provided target rather than Cloudflare Pages, and use `AUTH_COOKIE_SAME_SITE=lax` after adopting that hostname.

## API permissions

- Verify Express route middleware, capability checks, organization filters, and error handling.
- Confirm API client credentials and CSRF headers are working.

## Database/data loss risk

- Review Prisma migrations and data scripts.
- `pnpm --filter @faako/dev-erp run dev:with-backend` and `pnpm run dev:dev-erp` run local Prisma predeploy automatically before starting.
- Run `pnpm --filter @faako/dev-erp run predeploy:local` manually before deployment when Prisma migrations changed and you are not starting dev.
- Root shortcut: `pnpm run predeploy:dev-erp`.
- Deploy the additive `20260531000000_add_invoice_paid_amount` migration before relying on invoice partial-payment fields.
- For Faako Onboarding, confirm `FAAKO_DATABASE_URL` points at the intended Faako API database and the Faako API migration for signup management fields has been deployed before using owner, notes, timeline, email delivery, or PDF metadata updates.
- Confirm `ENFORCE_DATABASE_ISOLATION=true` where appropriate.
- Set `MONITORING_ARCHIVAL_BACKUP_VERIFIED_ON` only after restoring a backup into a separate database and checking it. Archival deletes old monitoring records nightly; see `system-health-phase2.md`.
- Confirm local work cannot accidentally write to production data.
- Keep local `VITE_API_BASE=""`, `AUTH_COOKIE_SAME_SITE=lax`, and `AUTH_COOKIE_SECURE=false` so Vite proxies `/api` to `VITE_API_PROXY_TARGET` and local HTTP can persist auth cookies instead of inheriting hosted settings.

## Customer/user data

- Protect users, organizations, customers/clients, invoices, accounting, reports, OAuth tokens, and integration data.
- Avoid logging secrets or sensitive operational records.

## Payments/receipts if relevant

- Verify rent, invoice, accounting, payment-adjacent, and reporting calculations before deploy.
- For invoices, verify total, payment received, balance due, and manual status behavior for unpaid, partially paid, and fully paid records.
- Deploy migration `20261225100000_paystack_fee_accounting_source` before the code that records Paystack fees. After the first live Paystack payment, confirm a "Paystack fee" expense appears in Finance > Expenses and matches the fee on Paystack's transaction page.

## Inventory/bookings/orders if relevant

- Deploy the additive `20261222090000`, `20261222100000` and `20261222110000` booking migrations before the code that uses them.
- Before an organisation turns on client reminders, set `APPOINTMENT_FROM_EMAIL` to a sender verified in Resend, and check the organisation's timezone in Appointments > Settings.
- Deploy the additive `20261223110000_organisation_profile` and `20261223120000_email_deliveries` migrations before the code that uses them.
- Deploy the additive `20261223100000_clients` migration before the code that uses it.
- Deploy the additive `20261223090000_module_settings` migration before the code that uses it.
- Before turning Rent off in Settings > Modules, open Rent on every device that records payments offline so they sync, then use Export balances. Rent stays on until someone turns it off.
- Verify appointments, bookings, rent records, operational records, and any inventory/order-like flows.

## Environment variables

- Compare required values against `apps/dev-erp/.env.example`.
- Deploy the portfolio migrations in order (`20261231120000_portfolio_content`, `20261231130000_portfolio_revision_updated_at`, `20270101120000_portfolio_documents`, `20270101130000_portfolio_publications`); all are additive.
- Deploy `20270102120000_portfolio_images` (additive: the `PortfolioImage` table and `PortfolioPublication.images`) before the image upload code.
- Portfolio publishing stays off until `docs/apps/dev-erp/portfolio-publishing-setup.md` is followed: deploy hooks and build secret on Railway, snapshot address and secret on Cloudflare Pages.
- `PORTFOLIO_SITE_URL` defaults to `https://nanaabaackah.com`. The import needs the portfolio build that publishes `/portfolio-content.json` to be live there first.
- Keep local/non-production `EMAIL_FORCE_TO=dev@nanaabaackah.com` so test emails do not go to customer or input addresses.
- Confirm `OAUTH_TOKEN_ENCRYPTION_KEY` when Google Calendar integration is enabled.
- Keep only browser-safe values in `VITE_*`.
- Confirm email workflow and AI/productivity endpoint variables point to the intended environment.

## Cloudflare Pages/Railway deployment

- Confirm Cloudflare Pages frontend build and `apps/dev-erp/dist` publish directory.
- Configure frontend `VITE_API_BASE` explicitly for Cloudflare Pages.
- For a same-site custom API hostname, confirm DNS resolves to the Railway custom-domain target and that `/healthz` returns the Railway API response before deploying the frontend value.
- Confirm Dev ERP API monitoring uses the deployed Railway/custom API host (`DEV_ERP_API_BASE_URL` or default `https://api.dev.nanaabaackah.com`) and that `/healthz` plus `/api/public/trust-stats` return non-HTML API responses.
- If Faako API monitoring should be active, set `FAAKO_API_BASE_URL` or `FAAKO_API_URL` to an API deployment that returns JSON from `/health`; do not use the Faako marketing website host for this API surface.
- Confirm `RAILWAY_WEBHOOK_SECRET` is set on the Railway API service and the Railway project webhook posts to `/api/webhooks/railway` using the matching bearer token, accepted secret header, or `?secret=<secret>`.
- Confirm Railway backend start command and repo-root `nixpacks.toml` behavior when deploying backend. A start command typed into Railway overrides the lower-memory start in `railwayRuntime`.
- After deploying, open `/healthz` and confirm `version` and `commit` match the release.
- Confirm `GLOBAL_ADMIN_EMAILS` includes whoever manages alerts and report schedules.
- Confirm `VITE_API_BASE` is a `nanaabaackah.com` address. The content policy in `public/_headers` blocks any other API host.
- Remove `VITE_GA_MEASUREMENT_ID` and `VITE_GA_ID` from the Dev ERP Cloudflare Pages project. They are no longer read.
- `nixpacks.toml` moved to Node 22. Check each Railway service's first deployment after this change.

## Rollback plan

- Identify previous known-good frontend and backend deploys.
- Document migration rollback or forward-fix requirements.
- Preserve real operational data and note any records created, modified, or corrected during rollback.

## Manual testing

- Test login, session refresh, capability-gated routes, and affected modules.
- Test at least one full workflow across frontend and backend.
- Test affected rent/payment records, customer/client data, reports, email workflows, and AI/productivity endpoints when relevant.
- For Faako Onboarding, test the table filters, row lightbox detail, blank wizard responses as `N/A`, status/owner/notes update, and email/PDF metadata display without submitting through the public Faako forms.
- Test responsive shell behavior for layout changes.
- Verify Dashboard and System Health show every registered app workspace, including optional internal apps as `Not configured` when their URLs are blank.
- Verify Reports contains scheduled email configuration and manual-send workflows only, then verify Audit Logs filtering, analytics, export, refresh, and mobile timeline layout separately.

## Post-deploy verification

- Confirm frontend loads and backend health/API routes respond.
- Check auth/session behavior and affected route logs.
- Verify no database isolation, integration, or capability errors appear.
