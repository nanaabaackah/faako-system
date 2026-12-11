# Dev ERP readiness audit — 2026-12-10

## Scope and repository alignment

This audit covers `apps/dev-erp`, its directly consumed shared packages, the
current `develop` branch, Paystack PR #92, mobile/navigation PR #312, and the
repository deployment classifiers. Remote references were fetched before the
review. The original worktree was clean on an unrelated TWE branch. Local
`develop` was 184 commits behind `origin/develop` and was not reset or
overwritten. The existing Paystack branch was checked out and merged with the
single newer `develop` commit without rebasing or rewriting history.

Open PRs at the start of the audit:

- #92 `feature/dev-erp-paystack-invoice-standalone`, target `develop`
- #312 `fix/dev-erp-mobile-navigation-notifications`, target `develop`
- #314 unrelated TWE remediation

PRs #92 and #312 were mergeable and green at their remote heads, but both were
reported as behind `develop`. Their only overlapping files were
`src/index.css` and `src/designSystemConsistency.test.js`; no duplicate payment,
notification, or navigation implementation was found.

## Consolidated findings

| Severity | Finding | Affected files/systems | Recommended action | Status |
| --- | --- | --- | --- | --- |
| Blocker | Merchant acceptance cannot be completed safely. No local `DEV_ERP_PAYSTACK_*` test configuration or disposable `DEV_ERP_TEST_DATABASE_URL` exists; only the existing development and production database configuration is present. | Local/isolated Paystack test API, disposable PostgreSQL, Paystack test dashboard | Provision or expose the already-approved isolated test API/database, test key, webhook signing secret and callback URL. Run the documented invoice, standalone, callback, webhook, receipt, refund and replay acceptance without touching production. | Open; #92 must not merge yet |
| High | Paystack's current webhook contract uses the timestamped `Paystack-Signature` header and a separate `whsec_` signing secret. PR #92 only verified the legacy API-key signature, which would fail after migration to restricted keys and lacked timestamp replay rejection. | `backend/payments/paystackGateway.js`, `paystack.routes.js`, tests, `.env.example`, README | Verify the current header first with a five-minute tolerance, refuse downgrade when it is present, and retain the legacy header only when the current header is absent. | Resolved on the local #92 branch; focused tests pass |
| High / P1 | Actual Cloudflare checks on the app-only PR #312 started the expected Dev ERP previews plus unrelated Faako ERP, Stroane, portfolio, Water, Stroane staging and TWE portal previews. Repository dependency-aware watch-path generation exists and passes; provider-side watch paths are broadly unenforced. | Cloudflare Pages project settings; `scripts/ci/cloudflare-watch-paths.mjs`; `docs/deployment/affected-app-ci-cloudflare.md` | Apply each project's generated include paths under Settings → Build → Build watch paths, retain dependency paths, then verify another Dev-ERP-only commit produces only the intended Dev ERP checks. | Open; live provider mutation requires approval and authenticated access |
| High / P1 | Railway is rebuilding unrelated services on repository pushes. GitHub deployment records show the TWE-only `develop` commit `de75509d2` created successful deployments for TWE, TTNGH, Baaba and Stroane staging. The later main commit `3ab5eee17` created deployments across TTNGH, Baaba, TWE and Stroane production/dev environments. | Railway service watch paths for four projects/environments; GitHub deployment records | Configure dependency-aware Railway watch paths for every service. Because this is a shared monorepo, keep the repository root available for workspace dependencies and use service-specific watch patterns rather than an isolated app root. Verify a one-app commit creates only that service deployment. | Open; live provider mutation requires approval and authenticated access |
| High / P1 | The root Railway launcher silently defaults to Dev ERP when no selector exists. A misconfigured service can therefore build or start the wrong application instead of failing closed. | `scripts/railway-service.mjs`, root `nixpacks.toml`, Railway service variables | Require `RAILWAY_WORKSPACE`, `RAILWAY_PACKAGE` or `FAAKO_RAILWAY_WORKSPACE`; add launcher tests and update the platform runbook. Confirm every existing service has an explicit selector before merging the fail-closed change. | Open; source change is safe only after provider variable inventory |
| High | Organisation management is read-only reporting, not self-service setup. The page exposes hierarchy/status/export but no create, module, permission, integration or settings workflow. | `src/pages/Organizations/Organizations.jsx`, organisation routes and schema | Extend the existing organisation and role models with tenant-scoped admin APIs and shared Faako forms; do not add a parallel organisation store. | Open roadmap item |
| High | Application management is still code/registry driven. The registry feeds navigation and monitoring, but is not the authoritative source for backend capabilities, organisation module toggles, API connections or credentials. | `appSystem.js`, `packages/config`, `src/pages/SystemHealth/PublishedAppsPanel.jsx`, `backend/monitoring/monitoring.registry.js`, README known limitation | Add database-backed application registrations and organisation-scoped configuration while retaining the registry as bootstrap/default metadata. Credentials remain encrypted/server-only. | Open roadmap item |
| High | Central configuration remains fragmented across 149 referenced environment keys, page-local settings and code registries. Dev ERP `server.js` is 13,626 lines and still owns unrelated configuration and business routes. | `backend/server.js`, `.env.example`, Settings, monitoring/config packages | Introduce one validated server configuration boundary, then extract feature routers/services incrementally. Preserve current env names with adapters. | Open; incremental work only |
| Medium | Sixty-day monitoring retention has safe archive/expiry primitives, rollups, tests and a read-only preview, but automatic archival/deletion is deliberately off pending backup/restore verification. Raw rows can continue growing. | `backend/monitoring/monitoring.retention.js`, Settings, migrations, production backup process | Rehearse backup restore and bounded archival on disposable PostgreSQL, review counts/query plans, then approve the guarded worker separately. | Partially implemented; activation blocked |
| Medium | The disposable PostgreSQL payment migration/concurrency suite is skipped without `DEV_ERP_TEST_DATABASE_URL`. Unit coverage cannot replace migration and locking evidence. | `backend/invoices/paymentLedger.postgres.test.js`, Paystack migrations | Run against disposable PostgreSQL 17 and the repository's forward-compatibility version before merge. | CI evidence exists at the old PR head; must rerun after webhook update |
| Medium | Production build succeeds but emits a 514.93 kB minified vendor chunk warning. PDF chunks are also large but already isolated. | Vite output, `vite.config.js`, dependency surface | Measure route-load impact and split the general vendor chunk by stable feature boundaries; do not hide the warning by increasing the limit. | Open performance item |
| Medium | Several declared dependencies have no source references: Font Awesome packages, `react-bootstrap`, `jquery`, `jquery.easing`, `stellar.js`, `waypoints`, and `@faako/notifications`. | `apps/dev-erp/package.json`, lockfile | Remove only after confirming no runtime/script/dynamic import use, then rerun lint, typecheck, unit, build and browser suites. Review the workspace dependency separately because it also affects deployment graphs. | Verified candidates; not removed in #92 |
| Medium | Email-kit usage is duplicated between the package import and deep relative imports, weakening the shared-package boundary. | Dev ERP email templates and `backend/server.js` | Adopt `@faako/email-kit` consistently without changing rendered output; retain snapshot tests. | Open consolidation item |
| Low | Proposal Playwright tests pass while emitting unhandled proxy errors for session and currency endpoints, which can hide new request failures in noisy logs. | `tests/e2e/proposals-interactive.spec.js`, Playwright route fixtures | Mock or explicitly assert every expected bootstrap request. | Open test-hygiene item |
| Low | PR #312 is aligned with `develop` and now consolidates transient action feedback across twelve operational modules using the shared expandable toast. Its notification panel and mobile navigation pass browser coverage at 390, 820 and 1440 px, but real iOS Safari acceptance is still pending. | PR #312, navigation, notification panel and toast presentation | Complete real iOS Safari focus, scroll, overlay and safe-area checks after #92 is accepted; do not merge #312 ahead of its Paystack dependency/order gate. | Code complete and pushed; device acceptance open |

## Verified existing implementation to reuse

- Immutable invoice payment ledger, transaction retry handling, reconciliation
  reporting and accounting projections already exist and are reused by #92.
- Paystack invoice and standalone intent models, tenant guards, independent
  verification, receipt claim state, full-refund reconciliation and idempotent
  settlement already exist in #92. No second payment service is required.
- Shared Faako UI actions, skeletons, fields, icons and the expandable toast are
  already used. PR #92's toast is top-right and expands downward.
- Monitoring has bounded pools, database-side statistics, alert consolidation,
  rollups, retention previews and guarded archive primitives. The remaining work
  is operational validation/activation, not a second monitoring subsystem.
- Organisation, role, module-access, settings and application-registry
  foundations exist. Self-service work should extend these models and APIs.

## Verification evidence

- `pnpm --filter @faako/dev-erp run lint` — passed after fixing one mutable-ref
  cleanup warning in `PaystackLinks.jsx`.
- `pnpm --filter @faako/dev-erp run typecheck` — passed.
- `pnpm --filter @faako/dev-erp run test` — 428 tests, 425 passed and 3 guarded
  PostgreSQL tests skipped; HTTP security tests passed with loopback permission.
- `pnpm --filter @faako/dev-erp run build` — passed with the vendor chunk warning
  recorded above.
- `pnpm --filter @faako/dev-erp run test:e2e` — 26/26 passed.
- Updated Paystack focused suite — 28/28 passed, including timestamped signature,
  replay tolerance, downgrade refusal, tenant scope, receipts and refunds.
- Deployment classifier/hosting policy suite — 12/12 passed.
- PR #312 after alignment — lint, typecheck and production build passed; 397
  unit tests ran with 394 passed and the same 3 guarded PostgreSQL tests skipped.
  The full browser run passed 26/28 initially; both remaining workflows had
  completed successfully but their text locators matched the toast's accessible
  announcement and visible title. The corrected, toast-specific onboarding and
  Trello flows then passed 2/2, including computed top-right placement and
  capsule-before-copy ordering for downward expansion.

Passing mocked and code-level checks do not constitute Paystack merchant
acceptance, production deployment approval, backup verification, email inbox
delivery proof, or provider-side deployment configuration evidence.

Current provider contract references reviewed on 2026-12-10:

- [Paystack webhooks](https://paystack.com/docs/payments/webhooks/)
- [Paystack payment acceptance](https://paystack.com/docs/payments/accept-payments/)
- [Paystack refunds](https://paystack.com/docs/payments/refunds/)
- [Cloudflare Pages build watch paths](https://developers.cloudflare.com/pages/configuration/build-watch-paths/)
- [Railway monorepo deployments and watch paths](https://docs.railway.com/deployments/monorepo)
