# REEBS Water architecture

Status: current-price implementation updated 2026-10-07; migration and deployed data/provider verification pending.

Release evidence and manual go-live checks: [Water release readiness](water-release-readiness.md).
Latest local stabilization evidence and remaining gaps: [Water production integrity checkpoint](water-production-integrity.md).
Standalone deployment decision: [REEBS Water standalone application ADR](../../decisions/reebs-water-standalone-app.md).

The former Water scheduled-pricing design is retired. The historical scheduling
documents are retained only as implementation history and are superseded by the
current-price model below.

Historical product-price scheduling, effective-window safety and snapshot rules:
[Water historical pricing](water-historical-pricing.md). This is a Water-only
exception to the generic current/future commercial-rule scheduling restriction.

## Boundary

Water is an independently deployable React/Vite application at
`https://water.reebspartythemes.com`, with its own entry point, routes, shell and
static-hosting fallback under `apps/reebs-water`. It reuses the shared REEBS
cookie-session provider, API client, organisation scoping, customers, vendors
and audit logging. It does not mount the REEBS Portal shell or import Portal UI.
Water stock, sales, payments, expenses, revenue and profitability remain
Water-scoped.

Default REEBS rental/event dashboards and financial totals must not include Water. Any future consolidated view must label `REEBS Core`, `Water` and `Consolidated` explicitly and apply finance permissions.

## Current request path

`water.reebspartythemes.com` → standalone Water SPA → shared authenticated API
origin → `/api/water` handler → organisation-scoped Water tables →
permission-shaped response → Water UI.

The legacy Portal URL `/admin/water` is only an external redirect. Portal
navigation and the Core Dashboard link directly to the Water application. The
Water app uses the shared `@faako/auth` provider and the same session/login/
logout endpoints as Portal; it does not create a separate account or role
system. Its current Water dashboard request is the frontend access check: a
backend 403 renders the authenticated access-denied state.

Water app access includes Owners, REEBS Admins, existing Managers, and dedicated
Water operators. Managers have read-only access; the API still checks the
required Water permission for each request. Owners and REEBS Admins remain
organisation-scoped under the existing platform administrator rules. Water
access does not itself grant cross-organisation access, and navigation
visibility is not authoritative.

Standalone navigation uses the REEBS sidebar layout, whose unchanged styles are
shared with Portal through `@faako/ui/reebs-sidebar.css`. Dashboard `/` comes
first, then an Operations group with Orders `/orders`, Customers `/customers`
and Stock `/stock`, then a Finance group with Payments `/payments` (owner and
admin, `canViewFinance`) and Reports `/reports` (owner and admin), then an
Administration group with Settings
`/settings` (owner and admin, `canManagePricing`) and Activity `/activity`
(owner and admin). Group headings are plain text. `/sales` redirects to
`/orders?new=1`. Each page's title is its module name; there is no breadcrumb.
The product picker is a Stock filter only. These modules render within the
shared Water workspace; navigation does not discard the selected Stock product
or order drafts. Navigation items can be hidden by permission, which is
presentation only: the API checks every request.
Pricing and authorized corrections live under Stock. Customer reads use the
existing Water-scoped directory, and creation uses `create_customer` on the
Water API. Orders always carry a `customerId`: a typed new name is created
through `create_customer` before the order is saved, and the order path never
creates customers by name or changes their contact details. No Core inventory or financial endpoints are introduced by these
routes. Mobile navigation is an expandable inline sidebar.

## Data ownership

- `waterProductConfig` owns each product's current `retailPrice`, `companyPrice` and `bulkPrice`. `waterPriceChange` is an informational audit log; it never determines an active selling price. `commercialConfiguration` continues to own the Water discount limit.
- `waterRestock` owns Water stock-in records and their editable unit-cost snapshots.
- `waterOrder` owns the order: customer, channel, payment method, date and notes shared by its lines.
- `waterSale` owns order lines: one product per line, with payment state, selling-price and cost snapshots. `waterSale.orderId` links a line to its order; it is nullable during rollout and readers use `COALESCE("orderId", id)`. Payments still apply to lines (`WATER_ORDER` payable id = line id). Authorised price overrides do not require a recorded reason.
- `waterAdjustment` owns Water-only stock corrections.
- `waterExpense` owns Water-only expenses.
- Shared `paymentRecord` / `paymentApplication` rows scoped to `WATER` and `WATER_ORDER` own verified collections. Sale payment status is a projection, not editable payment history.
- `waterMutation` owns durable command retry markers; commands include tenant, product, actor and payload fingerprint validation.
- `customer` and `vendor` identities may be shared, but Water activity is derived only through Water records.

The generic inventory product can remain linked for identity/vendor context. It is not the authoritative Water stock ledger.

The Water flow supports `gwater-15pk` and `sachet-water-30pk` (30pcs sachet water).
Quantities and prices are per whole pack. Under Stock, the product picker scopes
the ledgers, KPIs, price lookups, inventory locks and record-id mutations to one
product within the authenticated organisation. Dashboard and Orders use the
all-products view described below. Omitted product keys retain the 15-pack API
default. A new pack starts with no stock or prices, never copied legacy values.
Configure its current prices in Water's Pricing section or alongside a restock;
stock entry records its separate actual purchase cost. See the
[product setup and rollout notes](../../../apps/reebs-portal/docs/WATER_ARCHITECTURE.md#water-product-selection-2026-10-01).

Core Inventory APIs, stock activity, public inventory counts and Core inventory analytics exclude products whose source is `WATER` or which have an active `waterProductConfig` link. The Inventory screen may link staff to Water Business, but it must not fetch or present Water stock, revenue, cost or profit as Core Inventory data. Water movements remain in the Water ledgers and are not written to the Core `stockMovement` ledger.

## Pricing flow

New sale pricing follows:

`Water product key + organisation + sale channel + quantity` → server reads the product's current selling price (using the existing bulk threshold for retail) → optional owner/admin override → server calculates the total → `waterSale` stores the transaction snapshot.

The sale date does not select a selling price. The browser preview is informational.
Missing current selling prices block the sale with a controlled configuration
error. Current-price validation uses non-negative integer pesewas; zero is a
valid configured price. No production fallback literal is used.

Owners/admins can edit all three prices in the Water Pricing section or review
and change them during a restock. Restock purchase cost remains separate. Each
changed price writes a `waterPriceChange` audit row with the prior/new cents,
price type, actor when available, timestamp and source. A migration preserves
historical price records as audit-only rows, copies each product's currently
effective values into `waterProductConfig`, and removes the active schedule table
and sale-to-schedule reference. Existing sale price snapshots are retained.

New sale cost follows the recorded purchase history:

`latest eligible waterRestock.unitCost at the sale date` → `waterSale.unitCostAtSaleCents` snapshot → shared Water-only cost calculation.

A new sale without an eligible recorded purchase cost fails closed. Changing a
selling-price setting does not rewrite historical sales. Explicit restock
correction can restate affected sale costs inside its scoped transaction and
records a cost-correction audit event. Dashboard reads do not restate anything.
The Water app and API use `@faako/water-domain` for shared calculations: missing historical snapshots leave
COGS/profit unavailable, rather than substituting zero, a hardcoded cost, or a
later restock price. The legacy `unitCostAtTransaction` field is accepted when
present. Unknown restock spend/cash position and stock valuation also stay null.
An empty ledger does not pre-fill a guessed purchase cost.

Collections and settlement calculations also live in `@faako/water-domain`.
Period collection totals use `paidAt`; revenue uses the sale date. Live balances
remain separate from the selected historical period. Reversed application
history remains authoritative even when its net collected amount is zero.
Legacy paid flags are separately labelled and never invented as verified cash.
Recorded-price corrections cannot lower a sale below its collected amount or
rewrite payment facts; legacy paid totals require reconciliation first.

## Cost and finance access

Only owners/admins can manage purchase costs, stock, expenses, adjustments and
pricing. Water staff handle sales; their responses omit purchase costs, sale-cost
snapshots, private finance aggregates and expenses. Backend action checks and
response projection enforce this policy even for forged browser requests.
The additive `canRecordSales` response flag controls sales form/editor visibility;
managers are read-only. A missing flag fails closed in the standalone UI.

## Collection projection

The dashboard reads existing GHS `paymentApplication` / `paymentRecord` rows
scoped to `WATER_ORDER`, `WATER`, the organisation and selected active sale
product. Applied collections override a legacy sale paid flag, including partial
collections and fully reversed applications. Collections are not additional
revenue and do not create Core records. Rows without application history retain
the legacy paid-status fallback; this is not an immutable manual cash ledger.

New MoMo orders default pending. Selecting MoMo does not initiate a charge or
prove payment. Shared settlement marks an order paid only when fully covered.
Dashboard reads never persist these projections. Collection summaries follow
the selected sale period, not a collection-date cashflow reporting period.

One receipt can pay several order lines of one customer, across products
(`record_collection` with `allocations: [{ saleId, amount }]`, up to 20 lines).
The API locks every line in id order, caps each allocation at that line's
balance, and keeps an unallocated remainder only as consented customer credit.
The receipt is one `paymentRecord` with one `paymentApplication` per line.
Without `allocations`, `record_collection` pays one line as before.

A receipt's cash is counted once. Each applied application counts its own
amount, and the receipt's first applied application also carries the
unallocated remainder, so a receipt's applied rows add up to exactly the amount
received, whichever products it paid. An application written in a later
transaction than its receipt (`createdAt` differs) is a spend of retained
credit.

Customer credit can be applied in part: `apply_customer_credit` takes any
positive amount up to the smaller of the credit available and the order's
balance (RW-05).

Unapplied money on a receipt is spendable credit only under one rule
(`loadWaterCustomerCredit`): every application is a GHS Water order line of
the receipt's customer, and any reversed application is explained by a
reallocation. Receipts holding money that fail the rule are listed as "Credit
needing review" (`loadWaterCreditNeedingReview`, RW-06), the exact negation of
the same SQL. Listing them never makes them spendable. The customer drawer
shows them under the spendable amount.

### Payments module

`/payments` has four views, each a deep link: All payments (default),
`?view=outstanding`, `?view=credits` and `?view=reconciliation`. It is built
from the all-products read; it adds no write path, and every change still goes
through the audited Water commands (record, move, correct, apply credit).

- All payments: one row per receipt across products, where its money is now,
  any amount kept as credit, and its status (Applied, Moved, Credit only,
  Corrected). Corrected receipts stay listed and are left out of the total.
- Outstanding: open orders oldest first, with due dates, the overdue total and
  "Record payment".
- Credits: spendable credit per customer and the credit needing review.
- Reconciliation: legacy paid lines and credit needing review, then the
  receipts that were corrected or moved, with their reasons.

For owners and admins the all-products read adds `credits` (every customer's
spendable credit and credit needing review) and each collection row carries
`receiptAmountCents`. Staff responses never include either. Other roles see a
notice on `/payments` and record payments from Orders.

### Moving a payment

Owners and admins can move a manual receipt's money between one customer's
order lines, across products (`reallocate_payment`, RW-02). Without a customer,
a receipt can only move within its own order. The receipt (amount, method,
date, reference) never changes. Applications that change are reversed, new
ones are written with the receipt's date, unchanged ones are left alone, and
money no longer allocated stays as customer credit only with consent. A reason
is required; a `waterPaymentCorrection` row of type `REALLOCATED` keeps the
before and after allocations, and a receipt can be moved more than once.
Provider-verified and superseded receipts cannot be moved. A move must leave
at least one order line paid (`WATER_REALLOCATION_EMPTY`): a receipt counts
as cash received through its applied rows, so moving all of it to credit would
drop it from cash collected. Refunding or reversing a payment is Correct
payment.

The command locks the order lines in id order, then the customer's credit
lock, then the receipt, the same order as spending credit. A move whose
receipt changed between its first read and those locks is refused with
`WATER_REALLOCATION_STALE`.

Applications written by a move are not credit spends: a later application is
a credit spend only when no reallocation of that receipt shares its
transaction time. A receipt's reversed rows left by a move do not make its
remaining credit unspendable, and do not stop the receipt being corrected.

The shared unique key on `paymentApplication` (organisation, receipt, payable)
now applies to `APPLIED` rows only (migration
`20261224120000_water_payment_reallocation`), so a receipt can pay a line again
after a move. REEBS Core only adds an application together with a new receipt,
so Core behaviour is unchanged; the change still needs a Core review (D3).

### Due dates

`waterOrder."dueDate"` (a calendar date) is set when a pay-later (`credit`)
order is created: the order date in UTC plus the credit terms in effect at
that moment (`resolveWaterDueDate`; 14 days, `WATER_DEFAULT_CREDIT_TERMS_DAYS`,
until Settings changes them). Cash and MoMo
orders, and every order created before migration
`20261224090000_water_order_due_dates`, have no due date; the migration does
not backfill one (D5). Correcting an order's date keeps its terms by moving the
due date by the same number of days. An order is overdue when it has a due
date before today and a balance due (`isWaterOrderOverdue`). Changing the
terms never moves a stored due date.

### Reports

Owners and admins read reports under Finance › Reports
(`GET /api/water?report=<name>`, RW-09); anyone else gets 403
`WATER_REPORTS_FORBIDDEN`. Every report is built by
`@faako/water-domain/waterReports` from the all-products read, the same rows
the dashboard uses, and money totals go through the dashboard's own functions
(`buildWaterSummary`, the cash-counted-once rule, the credit loaders). So a
report's total and the matching dashboard figure agree; the integration run
checks this against PostgreSQL.

| Report | Period by | Rows |
| --- | --- | --- |
| Sales by product | Order date | Per product: orders, packs, sales, discounts, sales by method, paid, balance |
| Payments received | Payment date | Per receipt: received (0 if corrected), on orders, kept as credit, status |
| Outstanding and ageing | As of today | Per customer: balance, not yet due, 1–30/31–60/61–90/over 90 days overdue, no due date |
| Customer credit | As of today | Per customer: spendable credit and credit needing review |
| Corrections and moves | Correction date | Each `waterPaymentCorrection` row, with reason and who made it |

Periods are inclusive Ghana calendar days (`from`, `to`, `YYYY-MM-DD`, at most
ten years; either may be open) and use `Africa/Accra` explicitly. Packs are
never added across products. Orders without a due date are never aged (D5).

Reading a report is not audited. `format=csv` returns the same report as CSV
(amounts in GHS with two decimals, a byte-order mark, and text that could run
as a spreadsheet formula prefixed with `'`) and records `WATER_REPORT_EXPORTED`
with the report, period, row count and whether phone numbers were included.
Phone numbers are read from `customer` only when `includePhone=1` is sent for
a report that has a phone column.

### Activity

Owners and admins read Water's audit events under Administration › Activity
(`GET /api/water?activity=1&type=&before=`, RW-12); anyone else gets 403
`WATER_ACTIVITY_FORBIDDEN`. It reads `auditLog` for the organisation, only
actions starting `WATER_` (the underscore is matched literally), 50 a page,
newest first by id. Types narrow it to orders, payments, stock, customers, or
settings and exports. `presentWaterActivity` turns each event into a label,
who made it, the record and a few details (amounts, reasons, setting and price
changes); the raw metadata, which can hold before and after records with
costs, never leaves the API. The page is read only. Changing current prices
now also writes `WATER_PRICES_UPDATED`, so price changes appear there as well
as in the price history.

### Settings

Owners and admins change Water settings under Administration › Settings
(`update_water_settings`, RW-10). The API checks every field before saving
anything, writes only the values that changed and records one
`WATER_SETTINGS_UPDATED` audit event listing each change with its old and new
value.

| Setting | Stored in | Effect |
| --- | --- | --- |
| Credit terms (0–365 days) | `commercialConfiguration`, WATER `water_credit_terms_days` | Due date of new pay-later orders |
| MoMo, pay later on or off | WATER `water_momo_enabled`, `water_pay_later_enabled` | Methods a new order can use (`WATER_PAYMENT_METHOD_DISABLED` otherwise). Cash is always on. |
| Product display name | `waterProductConfig."productName"` | Name shown on every screen and report. Keys, pack sizes and units stay in code. |
| Bulk price threshold | `waterProductConfig."bulkThreshold"` | Pack count at which new sales use the bulk price |
| Currency, time zone | Code (`GHS`, `Africa/Accra`) | Shown read-only |

Terms and methods reuse the Portal's effective-dated commercial configuration
(`scheduleCommercialRule`): a change starts now, the previous value's row is
closed rather than edited, and a key that was never set uses the Water default.
Nothing is retroactive. Orders keep their stored due date, payment method and
prices, and an existing order keeps a method that has since been turned off.
Receipts can still be recorded by MoMo for any order. No migration is needed.
Staff receive the settings with the dashboard (they contain no money or cost)
so the order form offers only the enabled methods.

## Core Dashboard boundary

The Portal Core Dashboard uses `/api/dashboardOverview?scope=core`. That endpoint never returns Water sales, revenue, costs, customers, stock, payments, expenses or profit. Core order, booking and inventory queries exclude Water by business unit when available, Water source category and active `waterProductConfig` linkage. The Dashboard includes only a boundary notice and, for users with `water:read`, an external link to the Water app; it does not fetch Water data.

No consolidated Dashboard exists. A future consolidated view remains an explicit product decision and must require both Core and Water authorization while displaying `REEBS Core`, `Water` and `Consolidated` as separate labelled scopes.

Public inventory/storefront DTOs expose customer selling prices only. They must never add `purchasePriceGhs`, Water cost, supplier cost or margin.

## Orders and the all-products view

`create_order` records one order with up to 10 product lines in one
transaction. It locks each product's inventory in key order, prices every line
from that product's locked current prices, and records one `WATER_ORDER_CREATED`
audit event plus a `WATER_SALE_CREATED` event per line. A line error returns
the line's `lineIndex`. The older `sale` action still records a one-line order.

`GET /api/water?scope=all` builds each product's dashboard, filters each for the
caller's role with `presentWaterDashboard`, then merges them with
`mergeWaterDashboards` from `@faako/water-domain/waterProductsView`. Because the
merge runs after the role filter, a staff response never gains a field its
per-product responses lacked. Money totals are added; stock and pack counts are
not, because pack sizes differ. Rows are tagged with their `productKey`, and
the Water app sends each line's edit, payment or archive to that line's
product. The browser computes period totals with `buildWaterProductsSummary`,
which builds each product's summary from its own rows and cost basis before
adding money totals.

## Migration and deployment

Build and deploy `apps/reebs-water` independently from `apps/reebs-portal`.
The Water static host must serve its SPA fallback and set
`VITE_API_BASE_URL` to the browser-reachable REEBS API origin. The API's
production allowlist includes `https://water.reebspartythemes.com`; staging
deployments must add their exact Water origin to `CORS_ORIGINS_STAGING` (or the
existing environment-specific allowlist). Do not use wildcard CORS.

For existing Portal sessions to be shared on the Water subdomain, set the
backend's `USER_SESSION_COOKIE_DOMAIN` to the approved parent domain
`.reebspartythemes.com` in each deployed environment and retain HTTPS/Secure
cookies. This setting requires deployment-owner confirmation before rollout;
never put credentials or environment values in the frontend. The local standalone
development command is `pnpm dev:reebs-water`; it prepares the existing local
REEBS database and serves the app at `http://localhost:5179`.

For the two-product flow, deploy additive migration
`20260930190000_water_product_expense_scope` before the new API. Existing expenses
remain assigned to the former sole product, `gwater-15pk`; no quantities, amounts,
sales or payment facts are changed. New expenses use the selected product key.
This migration has been authored and schema-validated locally, not applied here.

Migration `20260828143000_water_pricing_integrity` creates the Water pricing configuration and transaction snapshot fields. It initializes existing organisations from an eligible linked Water product when available and otherwise preserves the previously established Water rates. It intentionally does not backfill historical cost snapshots.

The effective-dated commercial tables and sale cost snapshot also depend on the
reviewed Phase 6 commercial migration. Verify the complete migration history in
the intended environment, not just the Phase 7 migration. Previously reported
failed migration state has not been checked against a live database here. Never
mark a failed migration applied blindly or reset a shared database. Deployment
and migration execution remain manual; this review performs neither.

`/ready` checks database `SELECT 1` only. `/health/water` checks for at least one
organisation with one current price per tier and a current Water discount rule;
it returns status only. It does not certify the signed-in organisation, available
stock, historical cost completeness, migration history, providers or concurrency.

## Schema ownership

Water tables and columns are created only by Prisma migrations, which the API
applies before it starts. Water requests run no DDL and no backfills (since
`0.9.1`); a missing column now fails the request instead of being added
silently, so confirm `prisma migrate status` in each environment before
deploying. The Portal vendors module owns `productVendorLink`; Water reads it
only when it exists.

## Release identity

`apps/reebs-water/package.json` holds the Water SemVer. Each build publishes
`/version.json` with that version and the Cloudflare commit (`CF_PAGES_COMMIT_SHA`,
or `GITHUB_SHA` in CI). Changes are recorded in `water-changelog.md`. Release tags
use the product prefix (`reebs-water-v<version>`) and are created only after the
deployment is verified.

An open Water tab checks for a newer deployment every five minutes and when the
tab comes back into view, using the shared `AppUpdateNotice` from `@faako/ui`.
When the entry script has changed, it shows "Update ready" with Refresh now and
Later. It never refreshes by itself, so nothing a person is typing is lost. It
runs in production builds, and in other builds only with
`VITE_ENABLE_APP_UPDATE_NOTICE=true` (the browser tests set it).

## Deferred work

- Dedicated Water reporting exports and a labelled consolidated REEBS/Water report do not currently exist.
- Direct Water payment state remains embedded in `waterSale`. The existing shared Payments application targets `WATER_ORDER`/`WATER`; it must not create Core order/journal/receipt entries. Selecting MoMo in the Water form does not itself initiate a provider charge.
- The legacy MoMo callback locks the active target sale, validates exact amount/currency, and ignores exact replays. It no longer backfills unrelated sale references or settles archived sales. Real PostgreSQL/provider replay and race checks remain outstanding.
- New Water sale/restock submissions have no durable request-idempotency key. After an ambiguous save failure, reload and inspect the ledger before manually retrying.
- The frontend remains a large page component and should be decomposed gradually without changing the domain contract.
