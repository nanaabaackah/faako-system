# Stock catalogue fields (REEBS v1.0.0, R4.1)

Migration `20261224180000_stock_catalogue_fields` adds three product fields for
the Stock rebuild. R4.1 only adds and backfills them, so it changes no behaviour.
R4.2 starts using them (see the end of this page).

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

## How the API uses the fields (R4.2)

- **Public catalogue (R7, owner decision 27 Dec 2026).** The unauthenticated
  `GET /api/inventory` lists only active, non-archived, non-deleted items with
  `showOnWebsite = true` (inactive items are left out). Each item goes through an
  allow-list (`PUBLIC_CATALOGUE_FIELDS` in `inventory.js`): no SKU, stock count,
  reservations, reorder level, cost, supplier or ownership. Stock is a status,
  `stockStatus`: `in-stock` or `out-of-stock` for shop items and `check-date` for
  rentals. Only active variants are listed, with `inStock` instead of a quantity.
- **Rental endpoints** (`bouncy_castles`, `indoor_games`, `machines`) follow the same
  rules for anonymous requests (`_shared/publicRentalCatalogue.js`): only rows whose
  stock item is active and shown on the website, allow-listed fields, `stockStatus`
  `check-date`, and no quantities, piece counts or staff notes. Signed-in staff get
  the full lists as before.
- **Website.** `src/utils/publicStock.js` reads `stockStatus`, then the snapshot's
  `availability`, then an old count, so the website works with either API. Pages show
  "In stock" or "Out of stock", never "N left". The committed snapshot still holds
  SKUs, because the production visibility backfill (step 3 above) matches on them, but
  `src/content/publicCatalogue.js` removes them before any page sees an item, and a
  test checks the built site contains none. Remove them from the snapshot once the
  production backfill has run.
  **Release order:** release the website before the portal API, or the current
  website, which reads counts, would show every item as out of stock.
- **Staff reads** return all three fields.
- **Saves.** Owners and admins may send `showOnWebsite` (a boolean), `unit`
  (a short lowercase word such as `each`, `pack` or `pack of 6`) and `ownership`
  (`owned` or `outsourced`). Anything else is a `400 VALIDATION_ERROR`. A field that is
  not sent keeps its stored value. A new item starts hidden, in `each`, and is
  `outsourced` only if it is saved with a supplier and no explicit ownership. Staff
  edit requests do not carry these fields.

**Deploy order.** R4.2 must not reach an environment before that environment has R4.1
and the visibility backfill. Otherwise the public catalogue would be empty. Staging has
both (24 Dec). Production needs the R4.1 release and step 3 above first.

## Money fields are whole minor units (R8, RB-37)

`/api/inventory` reads every price and cost (`price`/`priceCents`,
`purchasePriceGbp`/`…Cents`, `purchasePriceGhs`/`…Cents`, `purchasePriceGbpFromCad`/
`purchasePriceCad…`, `saleValue`/`…Cents`) as whole pesewas or pence, under the plain and
the `…Cents` keys alike: 1250 means 12.50. Every portal caller already sends
`Math.round(amount * 100)`. A decimal used to be taken as a major amount and multiplied by
100, so 12 meant 0.12 while 12.5 meant 12.50; it is now refused with `400
VALIDATION_ERROR`.

## Product audit trail (R4.2, RB-11)

Every product change writes one audit entry (category `inventory`, target `product`)
in the same transaction as the change, with the request ID:

| Action | When | Metadata |
| --- | --- | --- |
| `PRODUCT_CREATED` | a new item | SKU, visibility, unit, ownership, opening stock |
| `PRODUCT_UPDATED` | a save or an approved staff edit request that changed something | `changes` (field → before/after), `costFieldsChanged`, `editRequestId` |
| `PRODUCT_ARCHIVED` / `PRODUCT_RESTORED` | archive or restore | SKU |
| `PRODUCT_DELETED` | soft delete (severity `warning`) | SKU |

A save that changes nothing writes no entry. Prices are recorded before and after; cost
prices are recorded by field name only, because audit readers may not hold
`inventory:cost_view`. Stock quantities keep their own ledger in `stockMovement`.

## Stale edits (R4.2, RB-04)

An update may send `expected`, an object of the field values the editor last loaded,
exactly as the API returned them (prices in cedis). Note the save itself sends prices in
pesewas, as the Stock page does today, for example
`{ "id": 7, "priceCents": 1250, "expected": { "price": 10 } }`. Whole-number fields
(category id, reorder level and quantity, attendants) compare by value, so `"19"` matches
`19`. `imageUrl` is not a stale-check field from the editor's side: the list returns a
fallback image when an item has none, so the editor leaves it out. If any stored value differs,
the save is refused before anything is written, including a staff edit request:

- `409`, legacy `code: "STALE_EDIT"`, shared `apiError.code: "conflict"`, `meta.requestId`;
- `fields`: the fields that changed; `current`: their stored values.

Allowed keys are the audited product fields plus `vendorIds`; an unknown key is a
`400 VALIDATION_ERROR`. Cost fields are ignored for users without `inventory:cost_view`,
so a guess cannot reveal a cost. A save without `expected` behaves as before, so current
clients keep working; the Stock editor sends it from R4.3.

## In the Stock editor (R4.3)

Owners and admins see **Ownership**, **Unit** and **Show on website** in the
item editor; staff see them read-only. Changes autosave like the other fields and are
audited. The Stock list's "Outsourced" filter uses the stored ownership, falling back to
supplier links only for responses without it. New items still start hidden; open the item
to show it on the website.

From R4.3b the editor is the shared `ERPDrawer` on the right (full width on phones).
The footer holds the autosave status, **Adjust stock** (for roles that adjust stock
directly) and **Save changes** / **Send for approval**. Closing the drawer, pressing
Escape, moving to the previous or next item, or choosing Adjust stock while an edit has
not been stored asks "Leave without saving?" first; before R4.3b those edits were
dropped without a word.

## Stock value (R4.3b, RB-15/RB-45)

The Stock page works out values from each item; it no longer reads the stored
`stockValue` column, which is selling price × stock and is only refreshed on some writes.
The rules live in `src/domains/inventory/stockValuation.js` so the Dashboard (R5) can
reuse them.

- **Selling value** is stock on hand × selling price.
- **Cost value** is stock on hand × the cedi purchase price. GBP and CAD purchase prices
  are another currency with no stored rate, so they do not count as a cedi cost. Items
  without a cedi cost are left out of the cost total; they are not counted at selling
  price.
- The "Stock value" card shows the cost total only to people who can see cost prices
  **and** only when at least 80% of the items in stock have a cedi cost
  (`COST_COVERAGE_THRESHOLD`). Otherwise it shows the selling value, labelled "At selling
  price". People who can see costs also get a line such as "Cost price known for 2 of
  907 items in stock".
- Item cards show "No cost price" instead of repeating the selling value as a cost.

## Stock list layout (R4.3b, RB-13)

On desktop the list shows each item's SKU, and its supplier if it has one, under the
name instead of in separate SKU and Vendor columns, which were mostly "-". Every column
but Product has a fixed width (in `src/styles/admin.css`, beside the table-layout rules),
so names get the spare room and the actions button keeps its size; below 56rem the table
scrolls sideways. Search still matches SKU and barcode. The breadcrumbs say "Stock".

On phones (720px and narrower) the list is one compact row per item: name and category
on the left, price and quantity on the right, with "Low" or "Out of stock" beside the
quantity. Tapping a row opens the editor drawer, which has Adjust stock and, for owners
and admins, Archive item. Bulk selection, Copy SKU and Copy barcode stay in the row menu
on wider screens.

## Bulk Show on website (R4.3c)

`PATCH /api/inventory` with `{ "action": "set-website-visibility", "ids": [...], "showOnWebsite": true|false }`
shows or hides up to 200 items at a time (`BULK_VISIBILITY_MAX_ITEMS`).

- Owners and admins only, the same roles that may tick the box in the editor;
  others get 403. An unclear value or bad id list gets 400 `VALIDATION_ERROR`.
- Only live (not archived or deleted), non-Water items in the caller's organisation that
  actually change are updated. The response lists `updatedIds` and an `unchangedCount`.
- Each changed item gets its own `PRODUCT_UPDATED` audit entry ("shown on website" or
  "hidden from website", `metadata.bulk: true`) in the same transaction as the change.

In the Stock list, owners and admins can select rows. The bulk bar then offers
**Show on website**, **Hide from website**, Move and Archive, each after a confirmation. Larger selections go in batches
of 200. A **Website** filter lists items shown or hidden, and the row note under each
name says "On website" for shown items.

## Booking windows and the housekeeping close (R4.3c, decision D3)

The Stock editor shows a **Booking windows** section for rental items. It lists every open
booking (pending or confirmed) that holds the item, with its dates, reference, status,
quantity and any variant SKUs. It comes from `GET /api/stockBookings?productId=` and needs
`inventory:read`. It returns no customer name, contact, venue, notes or amounts. At most 100
windows are returned, and the list says when there are more.

Availability is still worked out per booking date (`bookingAvailability`), so this list
explains the numbers rather than changing them. A booking that ended before today but was
never closed is marked **Past its end date**.

Owners and admins get one action on each past booking, through
`POST /api/stockBookings` `{productId, bookingId, action}`:

- a past **confirmed** booking can be marked **completed**;
- a past **pending** booking can be marked **cancelled**.

Nothing else is offered. Cancelling a confirmed booking is left to the Bookings module,
because it may involve a refund. A booking that is still running or ahead is refused
(`BOOKING_NOT_PAST`), as is one already closed (`BOOKING_LOCKED`). There is no bulk close,
and reservations are never reset. Each close runs in one transaction:

1. lock the booking row and check it holds the item;
2. release its variant reservations;
3. set the status;
4. write a `BOOKING_COMPLETED` or `BOOKING_CANCELLED` audit entry with
   `metadata.source = "stock_housekeeping"` and the previous status.

Payments, invoices and the booking's other fields are not changed.

> Roles, 25 Dec 2026: v1 has no Manager role, so the manager rights described in this
> file now belong to Owners and Admins only. See "Roles in v1" in
> `docs/security/authorisation-current-state.md`.
