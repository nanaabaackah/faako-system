# Reebs Frontend Documentation

## Overview
REEBS uses two approved frontend applications. `apps/reebs-website` is the public Astro site with React islands for interactive flows. `apps/reebs-portal` is the React/Vite operational application for authenticated staff workflows.

The app consumes the REEBS API wrapper at `/api/*` on `https://api.reebspartythemes.com`. Legacy `/api/*` browser calls are translated by `patchOrganizationFetch()` during the Cloudflare/API migration.

## Stack
- React 19 + Vite
- React Router for routing
- Contexts for auth and cart state
- CSS files (global + page-specific)
- FontAwesome + Lucide for iconography
- Leaflet for maps
- Framer Motion for animation

## Entry Points and Boot
- `src/main.jsx` bootstraps the React app and calls `patchOrganizationFetch()`.
- `patchOrganizationFetch()` maps legacy function paths to `/api/*`, includes credentials, and injects `x-organization-id`. It may attach an already-present legacy bearer token during the temporary compatibility period, but new browser logins use only the HttpOnly session cookie.
- `src/App.jsx` is the small application composition root.
- `src/app/AppProviders.jsx` owns provider and browser-router composition.
- `src/app/AppRouter.jsx` owns auth/access guards and route rendering.
- `src/app/routeConfig.js` owns URL, domain, and access metadata.
- `src/app/AppShell.jsx` owns public, admin, and store-mode shell behavior.
- `src/modules/*` provides domain entry points over existing pages during gradual migration.

## System Architecture (High Level)
```mermaid
flowchart LR
  Browser[Web Frontend (React/Vite)] -->|HTTPS| API[REEBS API Wrapper]
  Mobile[Manager App (Expo)] -->|HTTPS| API
  API -->|SQL| DB[(PostgreSQL)]
  API -->|Notifications| WhatsApp[WhatsApp Cloud API]
  API -->|Push| Expo[Expo Push Service]
  API -->|Geocode| OSM[Nominatim]
  API -->|Geocode (optional)| Google[Google Geocoding API]
```

## Route Map
Public pages live on the REEBS Website (Astro), not in the portal. Any other path
redirects to sign-in or to the dashboard (`src/app/routeConfig.js` is the source of truth).

Auth and admin pages:
- `/login` -> Staff sign-in, and `/reset-password`. Both use a plain portal frame with the
  REEBS Portal mark and no website header, cart or footer (UI-08, 28 Dec 2026).
- `/admin` -> Admin dashboard (KPIs)
- `/admin/inventory` -> Inventory
- `/admin/orders` -> Orders list
- `/admin/orders/new` -> Manual order builder
- `/admin/bookings` -> Booking admin
- `/admin/schedule` -> Scheduler
- `/admin/accounting` -> Financials
- `/admin/expenses` -> Expenses
- `/admin/hr` -> HR profiles
- `/admin/documents` -> Documents and invoices
- `/admin/timesheets` -> Timesheets
- `/admin/suppliers` -> Suppliers, under Stock (Owner and Admin). Bank and Mobile Money
  details are masked until shown, and each Show is audited. `/admin/vendors` redirects here (v1.1).
- `/admin/maintenance` -> Maintenance logs
- `/admin/delivery` -> Delivery board
- `/admin/roles` -> Roles and permissions
- `/admin/settings` -> Settings
- `/admin/customers` -> Customers
- `/admin/invoicing` -> Invoicing
- `/admin/marketing` -> Marketing and discounts

Protected routes use backend-compatible access classifications in `src/app/AppRouter.jsx`. Frontend guards are UX only; backend authorization remains authoritative.

## State Management
### AuthContext
Location: `src/components/AuthContext/AuthContext.jsx`
- Stores only safe logged-in user/profile metadata in localStorage or sessionStorage.
- `login(email, password, remember)` calls `/api/login`; authentication is carried by the secure HttpOnly session cookie, not a response token.
- `logout()` clears stored profile metadata and closes the cookie session.
- `updateUser()` merges and sanitizes safe profile updates.

### CartContext
Location: `src/components/CartContext.jsx`
- Cart items stored in localStorage.
- Fetches currency exchange rates from `v6.exchangerate-api.com` (requires `VITE_CURRENCY_API_KEY`).
- Provides `addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `convertPrice`, `formatCurrency`.

### CurrencyContext (optional)
Location: `src/components/CurrencyContext.jsx`
- Supports fallback rates and a separate exchange API key (`VITE_EXCHANGE_API_KEY`).
- Not currently wired in `App.jsx`, but available for future use.

## API Integration
All API calls should resolve through `/api/*` on the configured API base.
- `patchOrganizationFetch()` automatically maps legacy `/api/*` paths to `/api/*`, includes credentials, and adds `x-organization-id`. A previously supplied in-memory legacy bearer token may still be attached temporarily for supported compatibility clients.
- New frontend login responses contain no token, and the frontend does not store or persist a new session token.
- Set `VITE_API_BASE_URL` to override the API host (production: `https://api.reebspartythemes.com`). `VITE_BACKEND_BASE_URL` is a legacy fallback.

Caching:
- `src/utils/inventoryCache.js` caches inventory for 5 minutes in sessionStorage.
- `src/pages/Shop.jsx` has its own session cache for product lists.

## Key User Flows
### Shop
Location: `src/pages/Shop.jsx`
- Fetches inventory from `/api/inventory`.
- Filters out rental items by inventory product code.
- Supports search, category filters, in-stock toggle, pagination, and a featured carousel.
- Requires auth state to be ready and authenticated before it loads inventory.

### Cart
- Cart is stored locally and rendered via `CartOverlay` and `Cart` page.
- Stock limits are enforced when adding/updating items.

### Checkout
Location: `src/pages/Checkout.jsx`
- Creates or finds customer via `/api/customers`.
- Submits order to `/api/createOrder` (manual payment flow).
- Persists checkout draft in localStorage.
- Does not process payments; it records intent and order details.

Sequence diagram (checkout):
```mermaid
sequenceDiagram
  participant User
  participant UI as Checkout Page
  participant CustomersAPI as /api/customers
  participant OrdersAPI as /api/createOrder
  participant DB as Postgres
  participant Notify as WhatsApp/Push

  User->>UI: Fill delivery + payment details
  UI->>CustomersAPI: POST customer (name/email/phone)
  CustomersAPI->>DB: Upsert customer
  DB-->>CustomersAPI: customerId
  CustomersAPI-->>UI: customerId
  UI->>OrdersAPI: POST order (items, delivery, source=checkout)
  OrdersAPI->>DB: Create order, items, stock movements
  DB-->>OrdersAPI: orderId/orderNumber
  OrdersAPI->>Notify: Send manager WhatsApp/push
  OrdersAPI-->>UI: Confirmation payload
  UI-->>User: Order confirmed message
```

### Rentals Booking
Location: `src/pages/Book.jsx`
- Loads rentals from `/api/inventory` and bouncy castle metadata from `/api/bouncy_castles`.
- Validates booking form, adds bundle discounts, and posts to `/api/bookings`.
- Uses localStorage to save draft bookings.

Sequence diagram (booking):
```mermaid
sequenceDiagram
  participant User
  participant UI as Booking Page
  participant CustomersAPI as /api/customers
  participant BookingsAPI as /api/bookings
  participant DB as Postgres
  participant Notify as WhatsApp/Push

  User->>UI: Select rentals + event details
  UI->>CustomersAPI: Lookup/create customer
  CustomersAPI->>DB: Find or create customer
  DB-->>CustomersAPI: customerId
  CustomersAPI-->>UI: customerId
  UI->>BookingsAPI: POST booking + items
  BookingsAPI->>DB: Create booking + items (auto-add pumps if needed)
  DB-->>BookingsAPI: bookingId
  BookingsAPI->>Notify: Send manager WhatsApp/push
  BookingsAPI-->>UI: Booking payload
  UI-->>User: Booking received
```

### Login
Location: `src/pages/Login.jsx`
- Uses `AuthContext.login()` to authenticate and redirect to `/admin`.

## Admin Console Modules
Each admin page consumes a focused API endpoint:
- Inventory: `/api/inventory`, `/api/stock`, `/api/stockActivity`
- Orders: `/api/orders`, `/api/createOrder`
- Bookings: `/api/bookings`, `/api/customers`
- Scheduler: `/api/bookings` + inventory and customer lookups
- Accounting/Financials: `/api/financials`, `/api/orders`, `/api/bookings`
- Expenses: `/api/expenses`
- HR: `/api/hr`
- Documents + Invoicing: `/api/documents`, `/api/generateInvoice`, `/api/getInvoiceDetails`
- Timesheets: `/api/timesheets`
- Vendors: `/api/vendors`
- Maintenance: `/api/maintenance`
- Delivery: `/api/deliveries`
- Marketing/Discounts: `/api/marketing`
- Dashboard KPIs: `/api/orderStats`, `/api/userStats`
- Advanced dashboard insights: `/api/advancedAnalytics` with a safe Node fallback

The dashboard keeps immediate work and attention items first. Privileged users also
see an Advanced Insights panel with a 30-day revenue projection, booking day patterns,
repeat-customer rate, and predicted inventory cover. The panel identifies whether the
result came from the isolated Python service or the built-in fallback.

## UI and Styling
- Global styles: `src/index.css` (which loads `src/styles/global.css`) and `@faako/ui/compat.css`.
- Shared admin styles: `src/styles/admin.css`. Import it from JavaScript, just before the page's
  own stylesheet (`import "../../styles/admin.css";`), never with a CSS `@import`: a CSS import
  copies the whole file into that page's chunk. `src/styles/adminStylesLoadOnce.test.js` checks this.
- Page styles: per-page and per-component CSS files beside their components.

## Testing
- Playwright tests live in `tests/` with config in `playwright.config.ts`.
- Run with `npm run test:e2e` or `npm run test:e2e:ui`.

## Local Development
- Frontend only: `npm run dev`
- Full stack with API handlers: `pnpm run dev:reebs`

## Environment Variables (Frontend)
- `VITE_CURRENCY_API_KEY` for CartContext exchange rates.
- `VITE_EXCHANGE_API_KEY` for CurrencyContext (optional).

## Related Files
- Routing and layout: `src/App.jsx`
- Boot + fetch patching: `src/main.jsx`, `src/utils/organization.js`
- Auth: `src/components/AuthContext.jsx`
- Cart + currency: `src/components/CartContext.jsx`, `src/components/CurrencyContext.jsx`
- Inventory cache: `src/utils/inventoryCache.js`
