# REEBS Water changelog

Versions follow SemVer in `apps/reebs-water/package.json`. A deployed build
reports its version and commit at `/version.json`. Tags use
`reebs-water-v<version>` and are created only after the deployment is verified.

## Unreleased (towards 1.0.0)

Merge after 0.9.1. Deploy migrations `20261223120000_water_orders`,
`20261224090000_water_order_due_dates` and
`20261224120000_water_payment_reallocation` first, then the REEBS API, then the
Water app. The last one changes a shared payments index and needs a Core review
before it is deployed (D3).

### Added

- An "Update ready" prompt when a newer Water version is deployed while the app
  is open, with Refresh now and Later. It never refreshes on its own. Portal
  already had it; Water did not.
- Orders with several products. One order now holds a line per product. Each
  line keeps its own price, discount, cost snapshot and stock check, and the
  whole order saves or nothing does. One order discount is split across the
  lines in proportion to their value. (RW-01)
- `waterOrder` order records. Every existing sale became an order with the same
  number, so payments, credit and corrections still point at the same records.
  (RW-01)
- Dashboard and Orders show every Water product together. Orders lists one row
  per order; an order with several products shows its total, then a row per
  product. The dashboard adds money across products and shows stock per
  product. (RW-03)
- One payment can cover several order lines of the same customer, across
  products. The receipt dialog fills the ticked lines oldest first, each up to
  its balance; any remainder is kept as customer credit only with consent.
  (RW-07)
- Move a payment. Owners and admins can move a recorded payment to other
  orders of the same customer, across products, with a reason. The receipt is
  unchanged, the move is kept in the payment history, and money no longer
  allocated is kept as credit only with consent. A move must keep at least
  one order line paid, so the receipt stays in cash collected. (RW-02)
- Payments, under a new Finance group (owner and admin): All payments,
  Outstanding, Credits and Reconciliation, across every Water product. Moving
  a payment and recording one for an open order start from here too.
- Credit needing review. Money held on a payment that cannot safely be used as
  credit (part reversed without a recorded correction, or applied outside
  Water) is listed in the customer drawer with the reason. It stays unusable
  until reviewed. (RW-06)
- Part of a customer's credit can be used on an order. The credit dialog asks
  how much to apply, up to the order's balance or the credit available. (RW-05)
- Due dates. A new pay-later order is due after the credit terms, 14 days by
  default (D5), from its order date;
  cash and MoMo orders and every existing order have none. Correcting the order
  date moves the due date with it. Orders shows the due date, an "Overdue" pill
  and an Overdue filter; the dashboard shows the overdue count and balance.
  (RW-08)
- Dashboard periods: Today, Last 7 days, This month (default) and All time.
  Restock windows remain under Stock. (D9)
- Reports, under Finance (owner and admin): sales by product, payments
  received, outstanding and ageing, customer credit, and corrections and
  moves, for a calendar period in Ghana time. Totals match the dashboard. Each
  report exports to CSV; exports are audited and leave out phone numbers
  unless asked for. (RW-09)
- Activity, under Administration (owner and admin): Water's audit events,
  newest first, by type, with who made each change and what changed. Read
  only. Price changes are now audited too. (RW-12)
- Settings, under a new Administration group (owner and admin): payment
  methods for new orders (cash is always offered), credit terms for pay-later
  orders, and each product's display name and bulk price threshold. Changes
  are audited and apply from the moment they are saved. Recorded orders keep
  their due date, payment method and prices. (RW-10)

### Changed

- Cash is now counted on each line a receipt paid, with any remainder on the
  first line. Totals are unchanged; per-product cash is now correct when one
  receipt or its credit pays more than one product.
- Navigation groups Orders, Customers and Stock under Operations. Page titles
  are the module name ("Dashboard", "Orders", …) instead of "GWater", and the
  one-level breadcrumb is gone. (RW-11)
- The product picker appears only under Stock. Stock, pricing, restocks,
  corrections and expenses stay per product.
- Orders lists every order, not only those in the current restock window. Use
  search and the status filters to narrow it.
- Customer and date belong to the whole order. On an order with several
  products they cannot be changed from one product line.
- Payments live in the order window (R5). Opening an order shows its
  payments, with Correct and Move for owners, and the buttons to record a
  payment, use customer credit or verify an older paid order. Order, stock and
  expense rows have no buttons of their own, and the "#" column is gone; the
  whole row opens the record. Customers rows open the customer the same way.
- Recording money always uses the payment window, for one line or several.
  The old record-collection form is gone; the collection window now only uses
  credit, verifies older paid orders or corrects one payment.
- Layout follows the Faako UI rules (R5): spacing on the shared 4/8 tokens,
  one heading style, one close button, neutral panels, one save icon, button
  labels kept on phones, one pager under each table and only when there is a
  second page, and 44px touch targets. Dark mode uses the REEBS Water orange
  accent instead of teal; the login screen shows the REEBS Water logo.
- Phones show less at once: totals two to a row, status filters in one
  scrolling row, choices side by side, and order cards without Qty, Price and
  Paid (they are in the order window).
- Dashboard and Stock totals drop the "Water" prefix, use singular and plural
  correctly ("1 order"), and the finance detail no longer repeats a total
  already shown in a tile above it.
- Success messages are toasts, bottom right; errors stay on the page. Archive,
  undo, switching product with unsaved entries and closing a customer with
  unsaved changes ask in the Faako confirm window instead of a browser pop-up.
  Pages and sections show a skeleton while they load. (RW-15, RW-21)
- Shared: a Faako dialog under a confirm window leaves Escape and Tab to the
  confirm (`@faako/ui` ERPModal).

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
