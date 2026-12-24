# Staging catalogue copy

Staging has its own database. It starts with no stock items, so the portal's Stock
page and the staging website are empty. `scripts/imports/copyProductionCatalogueToStaging.mjs`
copies the production catalogue into staging so Stock can be tested against real items.

## What it copies

The source is the production API's **public** catalogue: `GET /api/inventory`,
`/api/bouncy_castles`, `/api/indoor_games` and `/api/machines`. These are the same
reads the public website makes. The copy needs no production credentials and carries:

- Items: SKU, name, description, category, price, quantity, image, item type and active flag.
- Variants: SKU, name, colour, size, stock, reorder level and price override.
- Rental details for bouncy castles, indoor games and machines.

It carries no customers, orders, bookings, payments, users, cost prices or suppliers.
Items that are switched off in production are not in the public catalogue, so they are
not copied. Rental records for those items are skipped and listed in the output.

## Safety

- Writes only inside the Railway staging service: `APP_ENV` and
  `RAILWAY_ENVIRONMENT_NAME` must both be `staging`. The portal's runtime environment
  also refuses a local database host, or a `DATABASE_URL` equal to `DATABASE_URL_PRODUCTION`.
- Writes need both `--apply` and `--confirm-staging`.
- Insert-only. An item whose SKU already exists in staging is left exactly as it is,
  including its variants and stock. Nothing is updated or deleted.
- One transaction: any failure rolls the whole copy back.
- Re-running is safe. Opening stock entries use the idempotency key
  `production-catalogue-copy-v1:<sku>`, and existing SKUs are skipped.
- Each copied item with stock gets one `StockIn` opening entry (source type
  `PRODUCTION_CATALOGUE_COPY`), so the inventory reconciliation balances.
- Before the transaction, the script runs the portal's own variant schema check
  (`ensureInventoryVariantSchema`). The running API already runs the same check on stock reads.
- The staging organisation comes from `REEBS_PUBLIC_ORGANIZATION_ID`, or
  `PUBLIC_ORGANIZATION_ID` if that is unset. It must already exist.

## Running it

In the Railway shell of the **staging** REEBS API service. The shell has no `pnpm`,
and `node` is not on its PATH, so add the build's Node folders first and call the
scripts with `node`:

```sh
export PATH="$PATH:/nix/var/nix/profiles/default/bin:/root/.nix-profile/bin:/mise/shims"
cd /app/apps/reebs-portal
node scripts/imports/copyProductionCatalogueToStaging.mjs                              # plan: fetches and summarises; no database
node scripts/imports/copyProductionCatalogueToStaging.mjs --check-staging              # read-only: what staging has and what would be added
node scripts/imports/copyProductionCatalogueToStaging.mjs --apply --confirm-staging    # writes the missing items
node scripts/maintenance/reconcileInventory.mjs staging                                # read-only check afterwards
```

If `node --version` still fails after the PATH line, find it with
`find / -xdev -type f -name node -perm -u+x 2>/dev/null | grep -v node_modules` and use the full path.
Locally, the same steps are `pnpm run catalogue:copy:staging:plan|check|apply`.

`--source=<origin>` or `REEBS_CATALOGUE_SOURCE_URL` changes the source API, and
`--source-dir=<folder>` reads saved JSON files instead.

## Verified locally (24 Dec 2026)

The copy ran against a fresh local database built from the migrations, with
production's catalogue of 1,167 items and 77 variants:

- The local API's public catalogue then matched production for every copied item:
  name, price, quantity, category, variant count and image.
- A second run added nothing, and a pre-existing item was left unchanged.
- The inventory reconciliation passed with no blocking findings.

Three production bouncy castles are switched off, so they were skipped.

Run on staging on 24 Dec 2026: staging's public catalogue then matched production
exactly (1,167 items, 77 variants, 4,722 units; 2 bouncy castles, 10 indoor games and
6 machines).

## Relationship to the CSV import

`inventory:import:staging:*` loads the 2025 stock sheets in `apps/reebs-portal/data/`
instead. Use one or the other. They share 790 SKUs, and both are insert-only, so
whichever runs first sets those items. The other would then add only the items it alone
has: for the CSV import, about 500 older items that are not in today's catalogue.
