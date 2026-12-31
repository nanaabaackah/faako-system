# REEBS 1.0.0 — release plan

Prepared 28 December 2026; updated 29 December. **Not released**, apart from R4.1 (step 2). This page records what REEBS
Portal 1.0.0 and REEBS Website 1.0.0 contain, the order they must reach
production in, and the rollback targets. It isn't evidence that any step
happened. Record each step's outcome where it says so below.

## Versions and tags

- `apps/reebs-portal/package.json` and `apps/reebs-website/package.json` are
  `1.0.0`. They were `0.0.0`, and no REEBS tag existed.
- Tags follow the `twe-v1.0.0` pattern: `reebs-portal-v1.0.0` and
  `reebs-website-v1.0.0`. Create them only after both are verified in
  production and the owner approves, on the `main` commit that was deployed.
  A tag records the release; it isn't proof that a deployment worked.

## Scope

v1.0.0 is a simplified portal with four modules: Dashboard, Stock, Settings,
and Users & Permissions. Public commerce stays paused, and there's no CMS. The
work came in R1–R8 of the REEBS v1 remediation: PRs #393, #394, #398, #400,
#402, #404, #407, #408, #411, #414, #418 and #421. See
[v1 module policy](v1-module-policy.md) for which modules are on.

## Migrations

Production runs migrations when the API deploys. Each one is reviewed and
non-destructive. The first two reached production with R4.1 (#425, 28 Dec); the
two role migrations come with the portal release.

| Migration | Kind |
| --- | --- |
| `20261224160000_request_time_schema_baseline` | Schema: moves request-time `ALTER/CREATE … IF NOT EXISTS` into a migration (RB-05). Additive, except that it rebuilds one variant unique index to include `variantName`, as the handlers already did at request time. |
| `20261224180000_stock_catalogue_fields` | Schema: adds Show on website, unit and ownership fields (R4.1). Additive. |
| `20261225120000_superuser_role` | Data: gives the system administrator account the stored Superuser role, at most one row per organisation, with the previous role in the audit log (RB-28, R6). |
| `20261225130000_remove_v1_roles` | Data: Manager, Warehouse, Driver, Sales, Viewer and Custodian accounts and open invitations move to Staff, each user with an audit entry. Its SQL comment has the rollback. |

## Release order

1. Confirm a production database backup point and record it below.
2. Release R4.1 (#408) and its migrations to production. Then the owner runs
   `node scripts/backfills/backfillShowOnWebsite.mjs` (count), followed by
   `--apply --confirm-production`, inside the production API service.
   Nothing later may reach production first: the public catalogue filters on
   Show on website, so it would be empty until the backfill has run.
   **Done:** R4.1 went to production on 28 Dec through #425 (`main` at
   `6cf0c5c83`), and the owner ran the backfill on 29 Dec.
3. Release REEBS Website 1.0.0 **before** the portal API (release PR #429). The new website
   reads `stockStatus`. The website live today reads counts, so against the
   new API it would show every item as out of stock.
4. Release the portal API and the portal (release PR `release/reebs-portal-1.0.0`, after #429).
5. Owner actions after release:
   - Update the Business phone to +233 27 774 1943 in Portal Settings. A
     saved value overrides the fallback on invoices and documents.
   - Pause REEBS Analytics in Railway
     ([runbook](operations-runbooks.md#pausing-reebs-analytics-owner-action)).
   - Remove the unused `OPENAI_API_KEY` variable from the portal's Railway
     services.
6. Run the [release checklist](release-checklist.md) checks that apply to
   v1.0.0. Bookings, orders, invoices and payments are off, so only their
   off state is checked.
7. After the owner approves, create the two tags. **Done** 30 Dec, on `a36f96a1d`, with GitHub releases.

## How the release branches differ from develop

The release branches start from `main` and take each REEBS app as it is on
develop, plus only the shared changes it needs. Three things are deliberately
different from develop:

- The portal keeps `main`'s start command (`pnpm run server:with-migrate`).
  develop's `node backend/server.js` belongs to the Railway cost work (#419),
  which is released separately.
- The portal leaves out `import "@faako/validation/strict-csp"`. `main`'s
  `@faako/validation` is on zod 3, which has no eval probe. develop's zod 4 is
  shared with other apps, so it stays out of this release.
- The portal stays on `react-router-dom` 7.18.2, the copy `@faako/ui` uses on
  `main`. With 7.18.8 the build bundled two copies and failed on load.

## Rollback targets

Record the live deployment of each component right before releasing it.

| Component | Rollback target |
| --- | --- |
| Repository | `main` at `6cf0c5c834c3e34fd44f88dd9ce57e7711ca324a` (28 Dec 2026, R4.1 only), the last `main` before the rest of REEBS 1.0.0. Before R4.1: `5fa1680ca7952dbacde150afc10cb513dcb5bfbe` (25 Dec) |
| Portal API (Railway) | Previous production deployment: record its ID here before step 2 |
| Portal (Cloudflare Pages) | Previous production deployment: record its ID here before step 4 |
| Website (Cloudflare Pages) | Previous production deployment: record its ID here before step 3 |
| Database | Backup point from step 1. Prefer forward fixes: the schema migrations above only add columns and rebuild one index. |

To undo `20261225130000_remove_v1_roles`, roll the code back first, then run
the rollback SQL in that migration's comment. This release refuses the
removed roles, and older code still offers them.

## Outcome

Fill in at release: dates, deployment IDs, backfill counts, checks run and by
whom, and the tag commit.

| Step | Outcome |
| --- | --- |
| 1. Backup | Owner confirmed a backup before #425 (28 Dec) and before #430 (29 Dec). |
| 2. R4.1 and backfill | #425 merged to `main` as `6cf0c5c83` (28 Dec). The owner ran the backfill in the production API shell (29 Dec). Counts were not recorded here. |
| 3. Website | #429 merged as `b6956c7f6` (29 Dec). Pages deployment `bb946257`; previous `c9758633`. Read-only check at 1280 and 390 px: ten pages answered 200 with no page errors, the footer shows +233 27 774 1943, and commerce is paused. |
| 4. Portal API and portal | #430 merged as `a36f96a1d` (29 Dec). `/api/health` reports that commit with the database ready, so both role migrations applied at start-up. The public `/api/inventory` lists 1,067 items, each with `stockStatus` and without counts or SKUs (it listed 1,167 before). Portal Pages deployment `c31bca8d` (previous `d60b0c5c`) shows the v1 sign-in page, and REEBS Water's sign-in loads. API rollback target: the Railway deployment of `b6956c7f6`. |
| Owner checks | The owner reported the signed-in checks of the four modules and of Water orders, and the step 5 actions, as done (30 Dec). |
| Tags | `reebs-portal-v1.0.0` and `reebs-website-v1.0.0` on `a36f96a1d`, the commit the API, portal and website all ran (30 Dec), with GitHub releases. |

The `main` push of #430 changed more than 500 files, so the Faako Notebook sync
stopped for manual review. Because that check failed, Railway skipped the Dev
ERP API deploy, which had no changes.

## REEBS Website 1.0.1

A patch release from `main`. Route islands send their first `/api` calls to
the API host. On production (29 Dec), about one in three Rentals loads called
the static site's `/api/*` first and got 404, because the fetch patch waited
for idle. The page fell back to its built-in snapshot. No API, portal or
database changes. Rollback: the previous Pages production deployment.

| Step | Outcome |
| --- | --- |
| Release | #433 merged to `main` as `6a9837509` (30 Dec). Pages deployment `d9634d37`; previous `455f57e5`. |
| Check | Read-only, at 1280 and 390 px. In the first run, shortly after the deploy, 4 of 10 Rentals loads still called the static site's `/api/*`; the served HTML already matched `d9634d37`. A later run was clean: 20 loads of Rentals and a rental item page, plus 8 cache-busted Rentals loads, sent every `/api` call to the API host. |
| Tag | `reebs-website-v1.0.1` on `6a9837509`, with a GitHub release (30 Dec). |
