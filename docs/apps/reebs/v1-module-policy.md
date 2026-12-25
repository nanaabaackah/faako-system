# REEBS v1.0.0 module policy

REEBS v1.0.0 runs the portal with four modules: **Dashboard, Stock, Settings,
and Users & Permissions**. Every other portal module is switched off. Switching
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
| `vendors` | Stock links outsourced items; Water reads suppliers | GET only |
| `customers` | Water manages its own customers | only with `scope=water` |
| `bookings`, `createOrder`, `checkoutQuote` | Anonymous website requests keep the `PUBLIC_COMMERCE_DISABLED` response | anonymous only; signed-in staff are refused |
| `maintenance`, `bookingAvailability` | Stock dependencies (open maintenance; booking commitments) | assigned to Stock |
| `contact` | Website enquiries still reach the CRM records and email | platform |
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

The sidebar groups are Overview (Dashboard), Stock (Stock, Maintenance), Water
Business (Water roles only) and Administration (Settings, Users & Permissions).
On desktop the quick-access tabs are hidden because they duplicated the sidebar.
Tablet and mobile keep the bar: Dashboard, Stock, Settings, and Water for Water
roles.

The Dashboard follows the same policy on the server (R5). `dashboardOverview`
does not read or return figures from a switched-off module: Orders, Bookings,
Delivery, Payments and Customers send nothing while they are off, whatever the
user's role allows. See `dashboard-quick-access-revamp.md`, "REEBS v1.0.0 stock
dashboard".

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
