# REEBS Portal architecture foundation

Status: implemented foundation; incremental domain migration continues.

## Architecture discovered

REEBS Portal is a React/Vite application with React Router, a co-located Express/functions backend, Prisma/PostgreSQL persistence, and shared Faako packages. Before this foundation pass, `src/App.jsx` owned providers, shell behavior, route guards, lazy imports, route declarations, analytics and global chrome. Frontend pages and backend functions remain largely feature-complete but vary in size and local conventions. Operational import, backfill, seed and maintenance files also lived at the application root.

REEBS Website is an Astro public site with route-level React islands for interactive commerce and customer flows. It remains a separate deployable surface and must not acquire portal authentication, database or admin ownership.

## Implemented target structure

```text
src/App.jsx                    composition entry only
src/app/AppProviders.jsx       router and application providers
src/app/AppRouter.jsx          route rendering and access guards
src/app/routeConfig.js         route metadata and lazy page ownership
src/app/AppShell.jsx           public/admin chrome and global behavior
src/modules/<domain>/index.js  frontend domain entry points
backend/modules/<domain>/      backend domain entry points/registry
scripts/imports/               operational imports
scripts/backfills/             data corrections and backfills
scripts/seeds/                 deterministic seed operations
scripts/maintenance/           explicit operator maintenance
```

Frontend and backend module entry points now exist for dashboard, bookings, rentals, orders, customers, inventory, delivery, invoicing, accounting, expenses, HR, maintenance, marketing, documents, audit, analytics, Water and settings. Vendors and authentication keep explicit supporting boundaries. The entry points prove dependency direction without rewriting large pages or backend handlers.

Only the low-risk audit backend adapter was moved behind a representative domain module. Existing routes, endpoint response shapes, authentication, permissions, organisation scoping and page behavior remain unchanged.

## Dependency rules

- `App.jsx` composes the application; it does not own route or domain behavior.
- Route configuration may import domain entry points; domains must not import the route tree.
- Frontend domain entry points may temporarily re-export legacy pages during migration.
- Backend domain entry points may temporarily re-export existing handlers; authoritative permission and tenant checks remain in backend handlers.
- Shared framework-neutral code stays in existing packages rather than new REEBS-specific packages.
- Water follows the standalone rules in `docs/architecture/reebs-water-domain.md`.

## Shared dialogs and notifications

- Confirmations use `useConfirm()` (`src/hooks/useConfirm.js`), served by
  `ConfirmProvider` over the shared `ERPConfirmDialog` and mounted once in
  `src/app/AppProviders.jsx`. It mirrors Dev ERP's provider:
  `if (!(await confirm({ title, message, confirmLabel, tone }))) return;`.
  `tone: "primary"` is for safe actions such as restore, and the default is danger.
- Outcomes use the shared `ToastProvider` from `UiSystemProvider` (`useToast().pushToast`),
  which sits bottom-right on desktop and full-width above the bottom edge on mobile.
  Successes are toasts. Errors stay inline when they belong to an open form.
- `src/app/sharedFeedback.test.js` allows `window.confirm`, `alert` and `prompt` only in
  pages switched off for v1.0.0, plus one editor that no route reaches. Each moves over
  when its module is rebuilt.
- Product setup (`/admin/inventory/products`) asks for names and destinations in
  `ProductSetupDialog` over the shared `ERPModal`, `TextField` and `SelectField` (R4.3b).
  Moves are picked from a list of active products or categories, so nobody types a name
  to match.

## Schema ownership

- Tables, columns and indexes are created by reviewed Prisma migrations only.
  Request handlers do not run `CREATE`, `ALTER` or `DROP`, so a read never takes a
  schema lock or stops on a missing privilege (RB-05).
- `20261224160000_request_time_schema_baseline` took over the objects that requests
  used to create: `apiRateLimitWindow`, `userPasswordResetToken`, `contactRequest`,
  `customerActivity`, `inventoryEditRequest`, `productVendorLink`,
  `inventoryVariant."variantName"` with its dimension key, and
  `maintenanceLog_productId_idx`. Every statement is idempotent, so on staging and
  production, where requests had already created them, it changes nothing.
- `backend/requestTimeDdl.test.js` fails if a handler gains DDL. Its pending list
  names the files that still have some: switched-off v1.0.0 modules (invoicing,
  accounting, expenses, people, delivery, marketing, documents) and the Water
  webhook. Move each file's DDL into a migration when its module is rebuilt.
- Not yet modelled in `prisma/schema.prisma`: the six tables above. Add the models
  before running `prisma migrate dev` against a database that has them, or Prisma
  will propose dropping them. Deployed environments already refuse `migrate dev`.
- Left in place on databases where requests created them: `product_barcode_org_unique`,
  `userSession_user_idx` and `userSession_active_idx`. Each duplicates an index the
  migrations already own; dropping them needs its own reviewed migration.
- Still a data write on reads: Stock and category requests seed the default source
  categories for the caller's organisation (`seedDefaultSourceCategories`). This
  moves to organisation setup in the Stock rebuild.

## Stock catalogue fields

- `product."showOnWebsite"`, `"unit"` and `"ownership"` are added in R4.1
  (`stock-catalogue-fields.md`). Website visibility is an explicit flag set by staff,
  not inferred from names or categories. Ownership is stored, not inferred from supplier
  links. Both are set from today's behaviour, so nothing changes until R4.2 reads them.
- From R4.2 the public `GET /api/inventory` lists only items with `showOnWebsite = true`,
  and its variants give `availableQty` instead of exact stock and reservations.

## Deferred refactors

- Split the largest page components into domain-local views, hooks and API adapters one workflow at a time.
- Move additional backend handlers behind domain entry points only with focused permission, tenant and contract tests.
- Continue shared API-client and validation adoption using compatibility adapters.
- Do not combine finance, analytics or reporting queries until Water exclusion behavior is explicit and tested.
- Keep authentication/session replacement, database redesign and framework changes outside this incremental programme.

## Operational scripts

Package commands retain their existing names while targets now live under `scripts/imports`, `scripts/backfills`, `scripts/seeds` and `scripts/maintenance`. Moving a script does not authorize running it; database-affecting operations remain environment-scoped and operator-controlled.
