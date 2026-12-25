# REEBS Portal settings architecture

## Scope

The Settings screen owns personal profile details, personal portal appearance,
staff account entry points, shared REEBS Core commercial schedules, organization document
identity, and local diagnostic information. It does not own statutory tax
configuration, accounting policy, inventory templates, or storefront design.

Water remains a standalone business domain. Its current Retail, Company and Bulk
prices are managed on the Water page, not in Settings → Commercial. Water prices
are stored in `waterProductConfig`; `waterPriceChange` preserves audit history
without controlling active prices. They are not included in REEBS Core revenue.

## Authoritative persistence

| Setting | Authority | Scope | Write access |
| --- | --- | --- | --- |
| Profile and avatar | `/api/staffProfile`, `user`, `employeeProfile` | Authenticated user and organization | Current user |
| Theme and font size | `/api/v1/portal-settings`, `systemConfig` key `portal.preferences.user.<id>` | Authenticated user and organization | Current user |
| Document identity | `/api/v1/portal-settings`, `systemConfig` key `portal.documentIdentity` | Organization | Owner/admin |
| Core commercial rules | `/api/commercial-config`, `commercialConfiguration` | `REEBS_CORE`/`SHARED` | Owner/admin |
| Water prices | `/api/water`, `waterProductConfig` and `waterPriceChange` | `WATER` | Owner/admin |
| Staff accounts | `/api/users` | Organization | Owner/admin for standard roles; the Superuser role for privileged roles (RB-28) |
| Advanced health cards | Browser offline queue and snapshots | Current device | Read-only diagnostic |

Browser storage is a compatibility cache for appearance and document rendering;
it is not the source of truth. Invoicing refreshes organization document identity
from the authenticated settings endpoint before using its cached copy.

## Theme application

`AppShell` owns the admin theme lifecycle. It loads the current user's cached
preferences immediately, refreshes them from the backend, applies
`data-admin-theme` and `data-admin-font-size` to the document root, and keeps the
`admin-theme` body class active across lazy admin-route transitions. Shared UI
tokens and Settings-specific dark-mode overrides consume those attributes.

## Security and integrity

- All settings reads and writes derive `organizationId` and `userId` from the
  authenticated session.
- Document identity writes are validated, transactional, and audited without
  recording contact values in audit metadata.
- Profile updates are transactional. A password change requires eight characters,
  revokes other sessions, and preserves the authenticated session performing the
  change.
- Internal `inventory-templates` website-content records require owner/admin
  authentication and use the authenticated organization; storefront content
  remains public only for the configured public organization.

## Deferred, non-live configuration

The legacy `/admin/website-template` URL remains only as a compatibility redirect
and is no longer advertised as a Settings feature. Inventory template drafts are
not shown in the active inventory menu because no outgoing message or document
consumer uses them yet. They must not be described as live templates until a
reviewed consumer, preview, and send/render test exist.

## REEBS v1.0.0 Business tab (R6, RB-17)

The "Commercial Config" tab is now **Business**:

- **Business details.** This is the former document identity, unchanged in storage
  (`portal.documentIdentity`).
- **Stock defaults.** These are stored as `portal.stockDefaults` and changed through
  `PUT /api/portal-settings` `{section: "stockDefaults"}`. Only Owners and Admins can
  change them, and each change writes a `PORTAL_STOCK_DEFAULTS_UPDATED` audit entry
  with the previous and new values.
  - *Low-stock level for new items.* A new item created without a level takes this
    value (default 2). Existing items keep their own stored limit, so no counts
    change when it is edited.
  - *Units.* This list feeds the unit suggestions in the Stock editor. "each" is
    always kept, because it is the column default. Each unit must match the Stock
    API's unit rule (`_shared/stockUnits.js`), and the list holds at most 30 units.
- **Currency and time zone.** These are shown as fixed values (Ghana cedi,
  Africa/Accra). Prices, documents, reports and dates assume them throughout, so
  offering a choice would be untrue.
- **Booking, delivery and deposit rules.** These are shown only while the Bookings
  module is switched on.
- **Manage categories.** This opens Product setup in Stock.

The Advanced tab's quick links now leave out switched-off modules, which leaves only
the Water app link in v1.
