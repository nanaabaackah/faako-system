# Stock catalogue fields (REEBS v1.0.0, R4.1)

Migration `20261224180000_stock_catalogue_fields` adds three product fields for
the Stock rebuild. Nothing reads them until R4.2, so this release changes no
behaviour.

| Field | Values | Starts as | Decision |
| --- | --- | --- | --- |
| `showOnWebsite` | `true` / `false` | `false` for every item, then the backfill below | D1, RB-09 |
| `unit` | text, such as `each` or `pack` | `each` | RB-12 |
| `ownership` | `owned` / `outsourced` (check constraint) | backfilled in the migration | owner decision #5 |

## Ownership backfill (in the migration)

An item becomes `outsourced` if the Stock page labels it "Outsourced" today: it has a
supplier link (`productVendorLink`) or a primary supplier (`product."vendorId"`), and
it is not a Water item. Everything else stays `owned`. Afterwards, an owned item
that has a top-up supplier can be switched back to owned without removing the supplier.

To see the number before deploying, run this read-only count in the Railway shell:

```sql
SELECT count(*) FROM "product" p
WHERE UPPER(COALESCE(p."sourceCategoryCode", '')) <> 'WATER'
  AND NOT EXISTS (SELECT 1 FROM "waterProductConfig" w
    WHERE w."organizationId" = p."organizationId" AND w."inventoryProductId" = p.id AND w."isActive")
  AND (COALESCE(p."vendorId", 0) > 0 OR EXISTS (SELECT 1 FROM "productVendorLink" l
    WHERE l."organizationId" = p."organizationId" AND l."productId" = p.id));
```

## Website visibility backfill (a script, run by the owner)

`scripts/backfills/backfillShowOnWebsite.mjs` marks the items the website lists
today, so nothing changes when R4.2 starts filtering the public catalogue on the flag.
"Lists today" means the website's committed snapshot combined with the live
`/api/inventory` feed, put through the website's own rules (`frontendInventoryFilters.js`,
`rentalCatalog.js`). Clothing, shoes, Water and test items stay hidden, as they are now.
Rentals under maintenance stay listed, because the website shows them as "Unavailable".

- **Plan (default):** read-only. Prints what would change.
- **Apply:** `--apply --confirm-<APP_ENV>`. One transaction. It only sets `showOnWebsite`
  from false to true, on items that are neither archived nor deleted, and writes one audit
  entry (`CATALOGUE_VISIBILITY_BACKFILL`). A re-run marks nothing.
- **Guards:** staging and production runs must happen inside the matching Railway service
  (`APP_ENV` and `RAILWAY_ENVIRONMENT_NAME` must agree). The script refuses if the
  migration has not run.

Verified locally on 24 Dec 2026, on a copy of the production catalogue with production's
public feed: 1,067 items listed (the snapshot and the live rules agree exactly), 1,067
marked and 100 left hidden. A second run marked 0, and stock, price and timestamps were unchanged.

### Order

1. Merge R4.1. Staging deploys and runs the migration at start-up.
2. In the **staging** API service shell:
   ```bash
   export PATH="$PATH:/nix/var/nix/profiles/default/bin:/root/.nix-profile/bin:/mise/shims"
   cd /app/apps/reebs-portal
   node scripts/backfills/backfillShowOnWebsite.mjs
   node scripts/backfills/backfillShowOnWebsite.mjs --apply --confirm-staging
   ```
3. Production gets R4.1 through the REEBS release branch. Then, in the **production**
   API service shell, run the same two commands with `--confirm-production`. Check the
   plan first: on 24 Dec it would have listed 1,067 items and marked 1,067.
4. Only after both environments are backfilled, deploy R4.2 (the public catalogue filters on the flag).

## Rollback

Redeploy the previous code, which ignores these columns. The backfill only sets a
flag that nothing reads until R4.2. If the columns are not wanted at all, drop them in a
separate reviewed migration.
