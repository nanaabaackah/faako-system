# REEBS v1 module policy

REEBS v1.0.0 runs the portal with four modules: **Dashboard, Stock, Settings,
and Users & Permissions**. v1.1.0 adds **Customers and Suppliers**
([release plan](release-1.1.0.md)). Every other portal module is switched off. Switching
a module off hides and refuses it. It never deletes or changes its records,
relationships, or booking reservations.

## Source of truth

`packages/config/src/publicCommerce/reebsModulePolicy.js` exports
`REEBS_ACTIVE_MODULES`, `REEBS_MODULE_KEYS` and `isReebsModuleActive`. Like the
public commerce pause, it is a reviewed code constant. There is no environment,
database, query-string or browser override. Turning a module back on is a code
change, reviewed and released with that module's regression tests.

## API gate (security boundary)

`apps/reebs-portal/backend/moduleGate.js` assigns every handler in
`backend/functions` to a module or to `platform`. `backend/server.js` checks the
gate before any handler or database work, for both `/api/<name>` and the
`/api/v1/*` aliases. A refused request receives:

- HTTP 403 with `code: "MODULE_INACTIVE"`, the owning `module`, and the shared
  `apiError` envelope (`permission_error`) with the request ID.

Browser preflight (`OPTIONS`) is never refused. A handler missing from the map
is refused, and `moduleGate.test.js` fails until every handler file is
classified.

These stay reachable while their owning module is off:

| Handler | Why | Rule |
| --- | --- | --- |
| `vendors` | Stock links outsourced items; Water reads suppliers | GET only (applies only if Suppliers is switched off again) |
| `customers` | Water manages its own customers | only with `scope=water` (applies only if Customers is switched off again) |
| `bookings`, `createOrder`, `checkoutQuote` | Anonymous website requests keep the `PUBLIC_COMMERCE_DISABLED` response | anonymous only; signed-in staff are refused |
| `maintenance`, `bookingAvailability` | Stock dependencies (open maintenance; booking commitments) | assigned to Stock |
| `contact` | Website enquiries reach the customer records and email whether or not Customers is on | platform |
| `paystack-webhook`, `water-momo-webhook`, `railwayEvents` | In-flight payments and operations events | platform |
| `managerBookings` | Manager app bookings (owner decision #4, 25 Dec 2026: the app is not in use) | bookings |
| `managerLogin`, `managerOrders`, `managerTokens` | Manager app sign-in, orders and push tokens (decision #4) | orders |
| `auditLogs`, `testEmail` | Owner tools | platform |

## Portal (navigation only)

Every route in `src/app/routeConfig.js` and every entry in
`src/config/adminModules.js` names its module. Entries of switched-off modules
are hidden and disabled, and their routes redirect to `/admin`
(`/admin/users` goes to `/admin/roles`). Sidebar search and notifications do not
request switched-off modules.

The sidebar groups are Overview (Dashboard), Stock (Stock, Suppliers for Owner
and Admin, Maintenance), Sales & Rentals (Customers, from v1.1.0), Water
Business (Water roles only) and Administration (Settings, Users & Permissions).
On desktop the quick-access tabs are hidden because they duplicated the sidebar.
Tablet and mobile keep the bar: Dashboard, Stock, Settings, and Water for Water
roles.

The Dashboard follows the same policy on the server (R5). `dashboardOverview`
does not read or return figures from a switched-off module: Orders, Bookings,
Delivery and Payments send nothing while they are off, whatever the user's role
allows. It reads no customer figures in v1.1.0 either. See `dashboard-quick-access-revamp.md`, "REEBS v1.0.0 stock
dashboard".

## Website while public commerce is paused (R7)

Owner decisions, 27 Dec 2026. `REEBS_PUBLIC_COMMERCE` (in `packages/config`) still keeps
checkout and booking off, and the storefront now matches what that means for visitors.
`STOREFRONT_CART_ENABLED` in `apps/reebs-website/src/config/storefrontCommerce.js` is
true only when one of the two is on.

- While it is off there is no cart: no cart button in the header (desktop or mobile), no
  cart drawer, no View cart buttons, and no Cart or Checkout links in the footer or
  account navigation. `/cart` shows the same paused page as `/checkout`, and `/book`
  already did.
- Products lead with an enquiry. Cards say "Enquire on WhatsApp", and the shop and
  rentals heroes and both detail pages say "Ask on WhatsApp", with a message that names
  the item, sent to +233 27 774 1943.
- The site has one phone and WhatsApp number, +233 27 774 1943 (owner, 27 Dec), held in
  `REEBS_CONTACT` in `packages/config`. The website and the portal's document fallbacks
  read it there. A business phone saved in Portal Settings still overrides it on portal
  documents.
- The home page "New arrivals" popup is removed.
- Switching checkout or booking back on restores every cart control. That is still a
  reviewed code change (see the comment in `reebsPublicCommerce.js`).

### Pages of items that leave the catalogue (RB-46)

Item pages are built from the committed snapshot (`src/content/public-catalogue.json`).
When `catalogue:refresh` drops an item (hidden in Stock, inactive or archived), its page
is no longer built. The refresh records its address, and any legacy address, in
`src/content/retired-catalogue-paths.json`, and the build sends them with a 301 to the
item's category page, or to `/shop` or `/rentals` when the category has gone too. An
item that comes back gets its page back and loses its redirect.

The build writes `dist/_redirects` with every static rule, catalogue rules included,
ahead of the splat rules, because Cloudflare Pages applies the first rule that matches.
The repo's `/* /404.html 404` fallback (checked by `pnpm hosting:check`) is written
last, so it can never shadow a real redirect. Cloudflare allows 2,000 static
rules, and the build fails before that limit; prune the oldest entries in the retired
list if it is ever reached.

## Before releasing the policy to an environment

1. On every POS device, open Sync Review and confirm nothing is queued. Queued
   POS, payment or booking actions are refused once their module is off.
2. Record row counts for orders, bookings, payments, customers and invoices.
   Check them again after release; the policy must not change them.
3. Confirm Water customers, Water supplier reads, website enquiries and the
   Paystack webhook still work on staging.

## Turning a module back on

1. Add its key to `REEBS_ACTIVE_MODULES` and update the tests that list the
   v1.0.0 modules.
2. Review its handler exceptions in `moduleGate.js`; exceptions for an active
   module are no longer needed.
3. Run that module's regression tests and a staging pass before release.
