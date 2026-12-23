# REEBS Water changelog

Versions follow SemVer in `apps/reebs-water/package.json`. A deployed build
reports its version and commit at `/version.json`. Tags use
`reebs-water-v<version>` and are created only after the deployment is verified.

## 0.9.1 (unreleased)

Deploy the REEBS API before the Water app.

### Fixed

- Orders link only to a customer chosen by id. Saving an order no longer matches
  a customer by name, overwrites that customer's phone or fails on a missing
  customer reference. A typed new name is created through `create_customer`
  first. (RW-04)
- Water requests no longer run `CREATE`/`ALTER` statements or vendor-link
  backfills. The `ALTER` on the shared `product` table briefly locked Portal
  inventory on every Water read. (RW-13)
- The Water app requests vendors only for users who can restock. (RW-13)

### Added

- `/version.json` release marker and this changelog. (RW-17)

### Before deploying

- Confirm `prisma migrate status` reports no pending migrations in the target
  environment, because Water no longer adds missing columns at runtime.
