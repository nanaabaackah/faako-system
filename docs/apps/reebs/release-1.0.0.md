# REEBS 1.0.0 — release plan

Prepared 28 December 2026. **Not released.** This page records what REEBS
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

## Migrations not yet on `main`

Production runs migrations when the API starts. Each one is reviewed and
non-destructive.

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
3. Release REEBS Website 1.0.0 **before** the portal API. The new website
   reads `stockStatus`. The website live today reads counts, so against the
   new API it would show every item as out of stock.
4. Release the portal API and the portal.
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
7. After the owner approves, create the two tags.

## Rollback targets

Record the live deployment of each component right before releasing it.

| Component | Rollback target |
| --- | --- |
| Repository | `main` at `5fa1680ca7952dbacde150afc10cb513dcb5bfbe` (25 Dec 2026), the last `main` before REEBS 1.0.0 |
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
