# REEBS Portal 1.1.0 — release plan

Prepared 30 December 2026; released 31 December (see Outcome). This page records what REEBS
Portal 1.1.0 contains, the order it reaches production in, and the rollback
targets. It isn't evidence that any step happened. Record each step's outcome
where it says so below.

## Version and tag

- `apps/reebs-portal/package.json` is `1.1.0`. REEBS Website stays at `1.0.1`:
  nothing in this release changes it.
- Tag `reebs-portal-v1.1.0`, following `reebs-portal-v1.0.0`. Create it only
  after the release is verified in production and the owner approves, on the
  `main` commit that was deployed.

## Scope

1.1.0 switches on two more portal modules, **Customers** and **Suppliers**,
next to Dashboard, Stock, Settings and Users & Permissions. Orders, Bookings,
Payments, Invoicing and the other modules stay off, public commerce stays
paused, and there's no CMS. All of it is PR #436.

Customers (`/admin/crm`, under Sales & Rentals; `/admin/customers` redirects):

- Add, view and edit in a side panel. Staff create and edit customers and see
  notes; only Owner and Admin archive and reactivate.
- An edit sends only what changed and is refused if someone else saved first,
  with an offer to reload.
- Archived customers open read-only. A website enquiry from an archived
  customer is linked to the record and flagged; the customer stays archived
  until someone reactivates them.
- Website enquiries are labelled as unverified and show what the form said.
  Follow-up tasks can be marked done, and close with the enquiry.
- No links into Bookings or Orders while those modules are off.

Suppliers (`/admin/suppliers`, under Stock; `/admin/vendors` redirects), for
Owner and Admin:

- Add, view and edit in a side panel, with the same changed-fields-only save.
- Archive and reactivate. Archived suppliers stay on the products already
  linked to them but are not offered for new links.
- A likely duplicate (same name, email or phone) is asked about before saving.
- Bank and Mobile Money details are not shown in lists. In a supplier's panel
  they are masked until someone chooses to show them, and each time is recorded
  in the audit log.
- Auto-link suggests product links from each supplier's supplied items. Nothing
  is linked until someone ticks the suggestions and applies them.
- The panel lists the supplier's linked products, with a link to each in Stock.

Every customer and supplier change is written to the audit log.

## Migrations

Production runs migrations when the API deploys. Both are reviewed and
additive; neither changes a row. Each file's header has its rollback SQL.

| Migration | Kind |
| --- | --- |
| `20261230120000_customer_identity_unique` | Schema: at most one active customer per normalised email and per normalised phone in an organisation (partial unique indexes). If duplicates exist it stops with a message instead of failing part-way. Production was checked read-only on 30 Dec 2026: none. |
| `20261230130000_vendor_archive` | Schema: `vendor.archivedAt`, `vendor.archivedByUserId` and an index. Every supplier starts active. |

## Release order

1. Confirm a production database backup point and record it below.
2. Re-run the read-only duplicate count for active customers (normalised email
   and phone) in production. It must be 0, or the first migration stops the API
   start-up. If it isn't, stop and resolve the duplicates by hand first.
3. Release the portal API and the portal together (release PR
   `release/reebs-portal-1.1.0`, from `main`). The website isn't released.
4. Run the [release checklist](release-checklist.md) checks that apply, plus
   the 1.1.0 checks below.
5. After the owner approves, create the tag.

### 1.1.0 checks (staging first, then production)

- Customers and Suppliers appear in the menu for Owner and Admin; Staff see
  Customers but not Suppliers.
- `/admin/customers` and `/admin/vendors` redirect to the new addresses.
- A website enquiry still arrives (staging: a synthetic one), and its customer
  opens with the enquiry labelled as unverified.
- A supplier's payment details are masked in its panel, and showing them
  leaves an audit entry.
- The supplier picker in a Stock item still lists suppliers.
- REEBS Water's customers still load (Water reads the same customer handler).
- Orders, Bookings and Payments still redirect to the dashboard.

## How the release branch differs from develop

As for 1.0.0, `release/reebs-portal-1.1.0` starts from `main` (`ceba8775a`)
and takes the portal as it is on develop at `622eb48a6`, plus only the shared
changes it needs: `@faako/config`'s module list, `@faako/security`'s
`customers:archive` permission ID and the `@faako/validation` supplier lead
time cap. The other shared packages already match develop on `main`.

The three 1.0.0 differences, re-checked on 31 Dec 2026:

- The portal keeps `main`'s start command (`pnpm run server:with-migrate`),
  which runs the two migrations when the API starts. develop's
  `node backend/server.js` belongs to the Railway cost work (#419).
- The portal keeps `react-router-dom` `^7.18.0`, the range `@faako/ui` has on
  `main`.
- No longer a difference: `main`'s `@faako/validation` is now on zod 4 with the
  `strict-csp` entry point, so the portal keeps
  `import "@faako/validation/strict-csp"`.

## Rollback

| Component | Rollback target |
| --- | --- |
| Repository | `main` at `ceba8775a` (31 Dec 2026, TWE 1.1.1), the last `main` before REEBS Portal 1.1.0. REEBS Portal 1.0.0 is `a36f96a1d`. |
| Portal API (Railway) | The production deployment of `f5863a342`, which the API ran before the release |
| Portal (Cloudflare Pages) | The production deployment before 31 Dec 2026, 09:12 UTC (IDs not recorded) |
| Database | Backup point from step 1. Prefer forward fixes: the migrations only add indexes and columns, and older code ignores them. |

To switch the two modules off without other changes, remove `customers` and
`suppliers` from `REEBS_ACTIVE_MODULES` and release that. Their records are
kept, and the API gate's read-only exceptions for Stock and Water apply again.

## Outcome

Fill in at release: dates, deployment IDs, checks run and by whom, and the tag
commit.

| Step | Outcome |
| --- | --- |
| 1. Backup | The owner confirmed a backup point before #443 was merged (31 Dec). |
| 2. Duplicate count | The owner confirmed the read-only count of active customers sharing a normalised email or phone was 0 (31 Dec), as on 30 Dec. |
| 3. Portal API and portal | #443 merged to `main` as `da0e2bd91` (31 Dec, 09:12 UTC). By 09:17 `/api/health` reported that commit with the database ready, so both migrations applied at start-up. The API ran `f5863a342` before. The portal build serving by 09:26 lists Customers and Suppliers as active. Pages deployment IDs were not recorded. |
| 4. Checks | Read-only, signed out: customers, enquiries and suppliers ask for sign-in; Orders and Payments are refused as switched off; the public `/api/inventory` still lists 1,067 items with `stockStatus` and without counts, SKUs, cost or supplier fields; the portal and REEBS Water sign-in pages load at 1280 and 390 px with no page errors. The owner approved the tag after the signed-in checks (31 Dec). |
| 5. Tag | `reebs-portal-v1.1.0` on `da0e2bd91`, with a GitHub release (31 Dec). |

`main` still has three customer dialog files that develop deleted in #436
(`CustomerCreateModal.jsx`, `CustomerDetailModal.jsx`, `useCustomerDialog.js`
under `src/pages/AdminCustomers`). Nothing imports them. Remove them in the
next portal release.
