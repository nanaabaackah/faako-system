# REEBS concise operations runbooks

## Deployment failure

Stop the rollout, identify whether build, migration, API, Portal, or Website failed, and preserve request/build IDs. Keep the last healthy components serving when contracts remain compatible. For a migration failure, do not rerun blindly. Compare `_prisma_migrations`, migration SQL, and actual schema; choose a reviewed resolve, forward fix, or restore. Rerun checks before resuming.

## Database unavailable

Confirm `/live` is alive and `/ready` is unavailable, then check Railway database status, connection limits, SSL settings, and recent deploy/migration activity without printing the URL. Pause writes if partial connectivity risks duplicate operations. Recover connectivity, run migration status plus read-only consistency checks, then validate core and Water separately.

## Payment provider or notification issue

Disable or communicate the affected payment route without changing recorded financial history. Preserve provider reference, REEBS request ID, sale/order ID, and timestamps—never credentials. For Water MoMo, replay the same provider event only after confirming the target sale and amount; the current update is repeat-safe but lacks a durable provider-event ledger. Reconcile provider records to REEBS before marking paid. Use forward corrections, not destructive reversal.

## Storefront outage

Confirm Cloudflare status and the public home, catalogue, product, cart, and checkout routes. If the API is healthy and only the frontend failed, restore the previous Pages deployment. If the API contract caused the outage, restore a compatible frontend or forward-fix the backend first. Validate SEO routes and checkout after recovery.

## Water module outage

Check API `/ready`, then `/health/water`. The latter is a global configuration
probe, not proof that every organisation is configured. Verify the actual
organisation's Water roles, current Retail/Company/Bulk values in
`waterProductConfig`, the Water discount rule in `commercialConfiguration`,
recorded restock costs, cost snapshots and migration history. `waterPriceChange`
is audit-only. Do not substitute Core prices or inferred purchase costs.
Restore the last compatible API/Portal or forward-fix configuration, then follow
the [Water readiness checklist](water-release-readiness.md) and confirm Core
metrics remain unchanged.

## Commercial pricing misconfiguration

Block the affected transaction path; do not fall back to guessed or hardcoded prices. Run the read-only consistency check and inspect authorized configuration. Correct REEBS Core rules in Settings or Water's current prices on the Water page with audit permissions. Verify selling price, internal Water cost, delivery/tax/deposit rules, and transaction snapshot behavior. Never expose Water cost publicly.

## Migration failure

Keep new code from serving if it requires the failed schema. Record the migration name and database error without credentials. Determine whether no SQL, some SQL, or all intended SQL applied. Do not reset a shared database. Review backup/forward-fix choices; use Prisma resolve only after schema evidence proves the selected state. Verify status, API readiness, core records, and Water records before continuing.

## Retention clean-up (count first, never scheduled)

`apps/reebs-portal/scripts/maintenance/retentionPurge.mjs` (owner decision, 27 Dec 2026) removes only short-lived operational rows: sign-in sessions expired or revoked more than 30 days ago, rate-limit windows untouched for a day, invitations never accepted that expired or were revoked more than 30 days ago, and Railway deploy events in the audit log older than 60 days. It never touches stock movements, products, settings, users, accepted invitations or any other audit entry.

Run it inside the target Railway service. With no flags (`node scripts/maintenance/retentionPurge.mjs` from `apps/reebs-portal`, or `pnpm run retention:count`) it only counts, in a read-only transaction, and prints the database host first. Removing needs `--apply --confirm-<APP_ENV>`; the deletes and one `RETENTION_PURGE` audit entry commit together or not at all. Run the count in staging, then apply there and check sign-in, invitations and the audit log before any production run. Running it in production is a separate owner decision. Nothing schedules it. It checks `APP_ENV` and the organisation after the portal's runtime configuration has loaded, so they match the database it connects to; locally it refuses if `.env.development` would change an `APP_ENV` given on the command line.

## Pausing REEBS Analytics (owner action)

REEBS Analytics (the Python service in Railway, `services/reebs-analytics`) only serves Reports, which is switched off for v1.0.0. The portal's backend module gate refuses `/api/advancedAnalytics` while Reports is off, and the endpoint falls back to its built-in forecast whenever the service is unreachable, so pausing it changes nothing users see.

1. In Railway, open the analytics service in each environment where it runs (staging, production).
2. On the active deployment, choose Remove. This stops it and its usage; the service, its variables and its deploy history stay.
3. Leave the portal's `REEBS_ANALYTICS_SERVICE_URL` / `FAAKO_ANALYTICS_SERVICE_URL` and secret variables as they are, so resuming needs no portal change.
4. A push that changes `services/reebs-analytics` starts a new deployment. To keep it off, disconnect the service's repository trigger in its Railway settings, or remove the new deployment again.

To resume, redeploy the latest image and check `GET /health`, then turn Reports back on as its own release.
