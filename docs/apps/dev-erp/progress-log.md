# Dev ERP Progress Log

### 2027-01-02 — Release 1.2.0

What changed: Portfolio image uploads (#469) released to main through #470 and tagged `dev-erp-v1.2.0`. As with 1.1.0, the Railway cost changes and dependency updates stay on develop.

Data impact: Migration `20270102120000_portfolio_images` (additive), applied at start-up.

Rollback notes: Revert #470. The table and column stay unused. A publication that uses uploaded images needs this code to build, so republish one without uploads first.

### 2027-01-01 — Portfolio image uploads

What changed: Image fields can use uploaded images as well as the site's own (owner decision, 1 Jan: store in Dev ERP's database, remove photo details on upload).
- **Storage.** `PortfolioImage` (migration `20270102120000_portfolio_images`). Uploads are checked by their bytes (JPEG, PNG, WebP), re-saved with sharp as WebP, turned the right way up, at most 2400 px, plus a 320 px thumbnail. Re-saving removes every photo detail (GPS, camera, owner). 15 MB each, 200 MB in total; the same picture is stored once. Addresses are `/imgs/uploads/<name>-<checksum prefix>.webp`.
- **Routes.** `GET/POST /api/portfolio/images`, `GET /api/portfolio/images/:id/file[?size=thumbnail]`, `DELETE /api/portfolio/images/:id`, Admin and `portfolio` permission, organisation-scoped, audited (`PORTFOLIO_IMAGE_UPLOADED`, `PORTFOLIO_IMAGE_DELETED`). Images in the draft or any publication can't be deleted.
- **Publishing.** Each publication records its uploaded images (`PortfolioPublication.images`); a draft using a missing upload can't be published. The build downloads exactly those images from `/api/public/portfolio/snapshot/image` behind the build secret, checks address, format and checksum, and writes them to `public/imgs/uploads/` (git-ignored).
- **UI.** Media & Documents: an Uploaded images panel (storage used, several files at once, where each is used, delete after asking). Image pickers: upload and choose in one step; uploaded images listed first.

Data impact: One new table and one nullable column, both additive. No existing rows change.

Rollback notes: Revert the code; the table and column stay unused. A publication that uses uploaded images needs this code to build, so republish an earlier publication without uploads before reverting.

### 2027-01-01 — Release 1.1.0

What changed: The portfolio editor and publishing (steps 1–6) released to main through #467 and tagged `dev-erp-v1.1.0`. Only the portfolio changes went; the Railway cost changes (health-check index drop, audit-log query, start command) and the dependency updates stay on develop for a later release.

Data impact: Four additive migrations (`20261231120000_portfolio_content`, `20261231130000_portfolio_revision_updated_at`, `20270101120000_portfolio_documents`, `20270101130000_portfolio_publications`), applied at start-up after a production backup.

Rollback notes: Revert #467. The new tables stay, unused. Publishing is off until `docs/apps/dev-erp/portfolio-publishing-setup.md` is followed.

### 2027-01-01 — Portfolio editor step 6: privacy check before publishing

What changed: `backend/portfolio/privacyCheck.js` scans the draft before every publish or preview.
- **Blocking:** anything that looks like a secret stops the publish (422, `PRIVACY_BLOCKED`) and is shown masked. That covers payment, GitHub, AWS, Slack and email-service keys, private keys, bearer tokens, and database addresses with passwords.
- **Warnings:** new email addresses (other than the contact email), links into a code repository (profile pages are fine), internal addresses (localhost, private IPs, Railway, pages.dev, the Dev ERP API) and prices. These must be acknowledged (409 `PRIVACY_REVIEW` otherwise).
- **Only new findings.** Warnings already on the live site, or before the first publish in the imported site content, are not repeated.
- **UI and audit.** `GET /api/portfolio/privacy-check` feeds the publish confirmation, which lists the warnings and asks to "Publish anyway". The audit records where and what kind of each acknowledged warning, never the text.
- Rollback publishes a snapshot that was public before, so it is not re-checked.

Data impact: None.

Rollback notes: Revert the code.

### 2027-01-01 — Portfolio editor step 5b: publishing

What changed:
- **Publish.** `POST /api/portfolio/publish { target, baseRevision }` saves an unchangeable `PortfolioPublication` of the draft, with a copy of the current résumé PDF. It then posts the Cloudflare Pages deploy hook for the live site or the preview.
- **Refusals.** It refuses other organisations (only `PORTFOLIO_ORGANIZATION_SLUG`, defaulting to `DEFAULT_ORG_SLUG`), a missing hook (503, nothing saved), a stale page (409) and an invalid draft (422).
- **Hook failure.** If the hook call fails, the snapshot is kept and the response says the build did not start (502).
- **Rollback.** `POST /api/portfolio/publications/:id/republish` publishes an earlier snapshot to the live site again, exactly.
- **History.** `GET /api/portfolio/publications` lists the history and whether publishing is set up.
- **The build's download.** It reads `GET /api/public/portfolio/snapshot?target=` and `/snapshot/resume.pdf`, behind `PORTFOLIO_BUILD_TOKEN` (constant-time comparison), never cached.
- **Audit and UI.** Publishes and rollbacks are audited. Overview shows Preview, Publish and the history.

Data impact: Additive migration `20270101130000_portfolio_publications` creates `PortfolioPublication`.

Rollback notes: Revert the code, or unset the deploy hooks to stop publishing. To make the site ignore published snapshots, remove `PORTFOLIO_BUILD_TOKEN` from Cloudflare Pages.

### 2027-01-01 — Portfolio editor step 4f-2: résumé PDF

What changed: The owner uploads the résumé PDF in Portfolio > Media & Documents (owner decision, 31 Dec 2026). `PUT /api/portfolio/documents/resume` takes the raw PDF: up to 5 MB, it must start with `%PDF-` and end with `%%EOF`, and only a readable file name is kept. Each upload replaces the previous one and is audited as `PORTFOLIO_RESUME_UPLOADED`. It stores the checksum of the draft's résumé text, so `GET /api/portfolio/documents/resume` can warn when the résumé is edited later. `GET .../resume/file` downloads it. Publishing the PDF to the site comes with step 5.

Data impact: Additive migration `20270101120000_portfolio_documents` creates `PortfolioDocument` (one row per organisation and kind, file bytes in the database).

Rollback notes: Revert the code; drop the table if it should go too.

### 2027-01-01 — Portfolio editor step 4f-1: choosing site images

What changed: The portfolio build publishes `/portfolio-media.json` (every image in `public/imgs`, by source name). `GET /api/portfolio/media` reads it from `PORTFOLIO_SITE_URL`, checks it, and keeps it for five minutes. Every portfolio image field (portrait, project cards, case study images and sections, article cards and galleries) is now a picker with thumbnails and search, not a typed path. Thumbnails ask for the site's WebP version and fall back to the original name. Portfolio > Media & Documents lists every site image and how many times the draft uses it. Adding a new image still means adding it to the site's files (owner decision: no uploads in 1.1).

Data impact: None.

Rollback notes: Revert the code.

### 2027-01-01 — Portfolio editor step 4e: Articles

What changed: Portfolio > Articles edits:
- the Blog page: featured article, article cards (title, date, reading time, image, button, summary, takeaways, tags), quick notes, reading list and search listing;
- one article page at a time: label, title, summary, search listing, tags, quick facts, and its sections' headings, points, cards and gallery.

Article slugs are shown but not editable, for the same reason as case studies. Record list fields can now reach one level down, such as a card's `cta.label`.

Data impact: None.

Rollback notes: Revert the code.

### 2027-01-01 — Portfolio editor step 4d: Projects & Case Studies

What changed: Portfolio > Projects & Case Studies edits:
- the project cards on Home, Projects, Résumé and About, and the Projects page search listing;
- one case study at a time, picked from a list: its title, summary, search listing, images, tags, facts, results, challenges, showcase, sections (heading, image, summary, points, cards, before/after) and buttons.

Diagram titles, captions and box labels can be edited, but not their layout. Slugs are shown but not editable, and case studies cannot be added or removed here: their addresses are public, and changing them needs redirects. A section's existing parts can be edited, but parts cannot be added or removed. Adds a checkbox for optional yes/no fields; unticking removes the field.

Data impact: None.

Rollback notes: Revert the code.

### 2027-01-01 — Portfolio editor step 4c: Experience & Skills

What changed: Portfolio > Experience & Skills edits:
- the Home experience timeline, services and skill logos;
- the résumé's roles (each with its highlights), figures, skill groups, certifications, top details and search listing;
- the About page lists (services, both stack columns, skills, certificates, education).

Record lists can now hold list fields. The shared content format's problems now read as plain sentences ("Fill this in.", "Keep this to 120 characters or fewer."), and an empty fixed figure is reported on its Figure field.

Data impact: None.

Rollback notes: Revert the code.

### 2026-12-31 — Portfolio editor step 4b: Overview and Profile pages

What changed: A Portfolio menu item under a new Content group, for people with the `portfolio` permission (Admins).
- **Overview:** checks the live site's content before importing it, then shows the draft's version and counts, and the version history with restore.
- **Profile:** edits the Home introduction, statistics, About page text, contact details, and the search listings for Home, About and Contact.
- **Saving:** edits save automatically 1.2 seconds after the last change, only when the draft passes the shared format; problems show beside their fields. A save from an out-of-date tab shows a notice with Reload. The shared list editors (add, reorder, remove) and the `usePortfolioDraft` hook are reused by the later pages. Adds `apiPut`.

Data impact: None.

Rollback notes: Revert the code.

### 2026-12-31 — Portfolio editor step 4a: saving drafts

What changed: `PUT /api/portfolio/draft` saves the draft when it passes the format (422 lists each problem with its path) and names the revision it started from (409 with the current revision otherwise). Unchanged content saves nothing. `GET /api/portfolio/revisions` lists saved versions with who saved them, `GET /api/portfolio/revisions/:revision` opens one, and `POST /api/portfolio/revisions/:revision/restore` makes it the draft again, audited as `PORTFOLIO_DRAFT_RESTORED`. Autosaves are kept in the version history, not the audit log: saves by one person within ten minutes update that session's version.

Data impact: Additive migration `20261231130000_portfolio_revision_updated_at` adds `PortfolioRevision.updatedAt`.

Rollback notes: Revert the code; the column can stay.

### 2026-12-31 — Portfolio editor step 3: storage and import

What changed: New `portfolio` permission (Admins have it automatically) protecting `/api/portfolio`. `PortfolioContent` holds the draft and `PortfolioRevision` every saved version. `GET /api/portfolio` returns the draft. `POST /api/portfolio/import` reads `PORTFOLIO_SITE_URL/portfolio-content.json` and checks it against `@faako/validation/portfolio-content`. With `{ "apply": false }` it reports what it would create; `{ "apply": true }` stores revision 1 and audits `PORTFOLIO_CONTENT_IMPORTED`. Running it again changes nothing, and it never overwrites a draft that differs from the site. See `docs/decisions/portfolio-content-publishing.md`.

Data impact: Additive migration `20261231120000_portfolio_content` creates two tables. No existing data changes.

Rollback notes: Revert the code; drop the two tables if they should go too.

### 2026-12-25 — Lower Railway memory and storage use

What changed: The API starts with `node backend/server.js`; the Railway pre-deploy command already applies migrations once per deploy, so the start no longer generates the Prisma client and migrates again inside two extra `pnpm run` processes (about 68 MB each). The audit log page counts distinct actors with a database `GROUP BY` instead of loading every matching row. Migration `20261225120000_drop_unused_healthcheck_status_index` drops the `HealthCheck` index on (`status`, `startedAt`), which no query uses (0 scans in production) and which takes about 80 MB.

Data impact: No rows change. The index is dropped with `DROP INDEX CONCURRENTLY`, so health-check inserts are not blocked. Tested on a disposable PostgreSQL 16 database: the full migration chain applies, a second run finds nothing pending, and the schema matches the migrations for `HealthCheck`.

Rollback notes: Revert the code. To restore the index, run `CREATE INDEX CONCURRENTLY IF NOT EXISTS "HealthCheck_status_startedAt_idx" ON "HealthCheck"("status", "startedAt");` outside a transaction and restore the `@@index([status, startedAt])` line. To return to the old start without a code change, set the Railway start command to `pnpm --filter @faako/dev-erp run server:with-migrate`.

### 2026-12-25 — Paystack fees recorded as expenses

What changed: The business absorbs Paystack's fee, so clients pay the amount due and Paystack pays out less. When a Paystack payment settles, Dev ERP reads the fee from Paystack's verify response and records it once as a paid expense (source `PAYSTACK_FEE`, labelled "Paystack fee"), in the same transaction as the payment. Invoice fees carry the invoice number. The settlement audit event records the fee. Checking an already-settled payment again adds a missing fee, so payments taken before this change can be backfilled one at a time.

Data impact: Additive migration `20261225100000_paystack_fee_accounting_source` adds one enum value. No existing entry changes. Fee entries are protected like other system entries: they cannot be edited or deleted. A missing, zero or implausible fee (not a whole number below the payment) records nothing. A refund does not remove the fee expense.

Rollback notes: Revert the code. The enum value and any fee entries stay; archive fee entries if they should be hidden.

### 2026-12-22 — Monitoring archival behind a restore check

What changed: The nightly retention job can now archive. It runs only when `MONITORING_ARCHIVAL_BACKUP_VERIFIED_ON` holds the date a backup restore was checked. It uses the existing tested archive and expiry functions in bounded batches, and Settings shows its status and last run.

Data impact: Deletes individual monitoring checks older than the retention period, after summarising them. Also removes expired summaries, read notifications for resolved incidents and old suppressed alert events. Services with open incidents are untouched. No business, finance or client data is affected.

Rollback notes: Remove the variable and redeploy. Records already archived remain as hourly and daily summaries.

### 2026-12-21 — Version 1.0.0: settings, finance pages, notifications

Feature/change name: v1.0.0 readiness Phases 9, 10 and 12.

Settings:

- Settings has pages for General, Organisation, Finance, Appointments, Notifications, Integrations, Modules, Users & permissions and All organisations. Every save is audited with the old and new values.
- Organisation holds the business name, contact details and registration and tax numbers. Finance holds the default currency, tax rate, payment terms, invoice notes, payment instructions and invoice number prefix. An empty field uses the built-in default.
- When those details change, every issued invoice without a copy first gets the old ones. So the client page, PDF and emails keep what was sent. Drafts use the current details.
- A new invoice prefix starts its own numbering. Existing numbers never change.
- Appointments has the usual length, start times, shortest notice and gap. They limit what clients can book; staff can still use any free time.
- Integrations shows only whether each service is set up. Keys never reach the browser.

Finance and notifications:

- Finance is split into Overview, Invoices, Payments, Expenses, Transactions and Reports. Reports totals each currency for a period and exports the transactions.
- An unused invoice builder in Finance, which nothing could open, is removed.
- Notifications has the inbox and a history of sent emails. It records the type, recipients, time and result, never the subject or message. "Sent" means the provider accepted the email.
- The dashboard shows active projects, open proposals, upcoming appointments, money owed, collected and spent.
- An organisation Admin who is not a platform admin was refused by default on Finance, Invoices, Projects and dashboard totals. "All organisations" now means the ones they may see: their own.
- Exported text that starts like a formula is escaped.

Known limits:

- The older 60-second status check still runs when alert emails or texts are on. Remove it only after confirming that production alert channels cover the same services.
- Not configurable yet: logo, proposal sender and default terms, expense categories, meeting providers and monitoring thresholds.

Data impact: Additive `OrganisationProfile` and `EmailDelivery` tables, `Invoice.senderSnapshot`, and four `BookingSettings` columns whose defaults match the previous behaviour.
Testing done: Unit tests, browser tests at phone, tablet and desktop widths, all migrations on an empty PostgreSQL database, and the new routes against a running server. Not tested: production data, Railway, Paystack test mode, a database restore, or an iPhone.
Rollback: Redeploy the previous version. The new tables and columns can stay.

### 2026-12-21 — Clients

Feature/change name: v1.0.0 readiness Phase 8.

- A client has its own record: name, contact details, notes, projects, proposals, invoices, payment links and appointments, with what they owe per currency. Organisations are still the groups that use this system.
- Existing records start with no client. Clients > Match records groups them by the name on them, and an admin confirms each group. A shared email address is shown as a hint and never links anything.
- Invoices and projects have an optional client picker. Records made from a proposal or a payment link take its client.
- An issued invoice keeps its own name, email and address when the client record changes.
- Each kind of record needs its own module permission to appear on a client. The audit log records which fields changed, not the contact details.

Data impact: Additive `Client` table and an empty `clientId` on five tables. No existing row changes until an admin links it.
Rollback: Redeploy the previous version. The table and columns can stay.

### 2026-12-21 — Grouped menu and module switch

Feature/change name: v1.0.0 readiness Phase 7.

- The menu has three groups: Business (Clients, Projects, Proposals, Finance, Appointments, Rent), System and Administration. Dashboard stays on top, and Profile sits with the account.
- Finance holds Accounting and Invoicing. Settings holds Organisations, Users & permissions, and scheduled emails. Appointments no longer sits under Rent.
- Old addresses, such as `/invoicing?invoiceId=`, open the new page and keep their details. API paths and permission keys are unchanged.
- There is one search, in the top bar, and one submenu. The list of published apps is on System Health only.
- An overdue invoice counts once in the Finance badge. It used to appear in two badges.
- Settings > Modules can turn Rent off or on. While it is off, its API, emails, monthly summary and count stop for everyone in that organisation. Records stay, and the switch is audited. The page exports every tenant's balance.
- Opening the user list no longer creates accounts for rent tenants.

Data impact: Additive `ModuleSetting` table. Rent stays on until someone turns it off.
Rollback: Redeploy the previous version. The unused table can stay.

### 2026-12-21 — Safety, audit records and memory

Feature/change name: v1.0.0 readiness Phase 6.

Access:

- Alert settings and report schedules apply to every organisation, so only a global admin (`GLOBAL_ADMIN_EMAILS`) can read or change them. Other Admins see a short explanation.
- The menu now matches the server: Admin sees everything, and any other role sees only its assigned modules. A role with no known module used to see the whole menu; it now sees only Profile.

Audit records:

- New events cover role access, inviting, editing, re-inviting and deleting users, alert settings, appointment settings, disconnecting Google Calendar, staff appointments, and creating, editing, paying, archiving and deleting accounting entries.
- They store what changed. They never store passwords, recipient lists or client contact details.
- Paid and invoiced accounting entries can no longer be deleted. They can be archived.

Security:

- `body-parser` is 2.4.0, for a published advisory that a malformed compressed request can stop a server without signing in. We could not reproduce it on Node 22 with 2.2.2. The override covers every Express 5 app in the workspace.
- `GET /api/public/trust-stats` returns only the organisation count. The revenue figure is gone.
- Webhook secrets are compared in constant time. App activity accepts the secret in headers only. Railway cannot send headers, so its webhook may still use `?secret=`.
- Google Analytics is removed from Dev ERP. The live content policy blocks inline scripts and allows API calls only to `nanaabaackah.com` hosts.

Memory and releases:

- `googleapis` loads only when a Google Calendar route is used.
- On Railway the server runs inside the launcher process (`railwayRuntime` in `package.json`), so pnpm and a second Node process no longer stay in memory. Client generation and migrations still run first.
- Railway builds use Node 22. Node 20 is past end of life. `nixpacks.toml` is shared, so this applies to every Railway service that uses it.
- Ten unused packages are removed.
- The version is 0.9.0. `/healthz` returns the version and commit, and Settings shows them.

Known limits:

- `zod` before 4.6.6 has an advisory about unlimited lists. Dev ERP's own request schemas contain no lists. Moving to zod 4 affects several apps, so it is separate work.
- `deepmerge-ts` 7 is used only by the Prisma command line, on our own configuration.
- The older 60-second status check still runs when alert emails are on. It goes when alert settings are merged, so that no alert is lost.

Data impact: None. No migration.

Rollback notes: Revert the code. To return to the old start command without a code change, set `RAILWAY_START_SCRIPT=server:with-migrate`.

### 2026-12-21 — Appointment providers and reminders, receipt resend, one financial summary

Feature/change name: v1.0.0 readiness Phase 5 (F-16, F-17, F-19, F-20 and owner decision N-5).

Appointments:

- Admins make active ERP users bookable, and set their weekly hours and time off, in Appointments > Settings.
- Clients choose a provider or "Anyone available", and see only free times. "Anyone available" goes to the least busy free provider.
- Two appointments conflict if they share a provider, or if either has no provider. The check runs inside the organisation's booking lock. Admins can book outside working hours but not over another appointment.
- An organisation with no providers keeps one shared calendar.
- Public bookings last 15 minutes to 4 hours, even when the request sends its own end time.
- Weekends, holidays, hours and emails follow the organisation's timezone (`Africa/Accra` by default). Victoria Day is no longer a week late in years when 25 May is a Monday.
- Client reminders go out 24 hours and 1 hour before. They are off until an admin turns them on. A missed send window is skipped. Appointments booked less than 24 hours ahead get only the 1-hour reminder.

Payments:

- An admin can resend a receipt whose delivery failed or stalled for 10 minutes. More than 24 hours after payment, the app warns that the client may receive it twice. Each resend is audited as `PAYSTACK_RECEIPT_RESENT`.

Figures:

- `GET /api/accounting/summary` totals the same rows as Accounting. The Dashboard, weekly report and public trust stats all use it.
- The Dashboard has a period filter, starting at month to date. It used to show all time. Unpaid amounts always cover every date. CAD is converted at today's rate, labelled as such, and also shown unconverted.
- Weekly report revenue now includes Faako subscriptions, as Accounting does.
- The Invoicing badge, Accounting badge and both pages share one overdue rule: an unpaid balance after credit notes, from the day after the due date. Invoices with no due date are overdue only if staff mark them so.
- "Primary DB" status is now a real query. It was always "ok".

Known limits:

- Clients cannot reschedule or cancel an appointment themselves.
- The Dashboard calendar shows a time as booked when any provider is booked. Use Appointments to book another provider at that time.
- Receipt emails remain disabled in production, like the rest of the Paystack integration.

Data impact: Three additive migrations: `20261222090000_booking_settings_timezone`, `20261222100000_booking_providers` and `20261222110000_booking_reminders`. Deploy them before the code. Existing appointments have no provider and keep blocking every provider at their time.

Security impact: The public slot list shows provider names and ids only. Provider changes are Admin only, tenant-scoped and audited.

Testing done: Unit tests for timezones, clock changes, holidays, availability, receipts, totals and overdue rules. PostgreSQL tests for simultaneous bookings, tenant isolation and competing reminder workers. Playwright tests at 390, 820 and 1440px. No real email was sent.

Rollback notes: Turn reminders off or revert the code. The new tables and columns can stay.

### 2026-12-21 — Confirmation dialogs, bulk results and mobile finance fixes

Feature/change name: v1.0.0 readiness Phase 4 (UX and mobile), including F-14.

What changed:

- Every browser confirmation pop-up is now the shared in-app dialog. Escape closes only the confirmation, so the record behind it stays open.
- Voiding an invoice and declining a quotation now ask first. If money was already received, the void dialog shows the amount and says voiding does not refund it.
- Bulk archive and delete in Invoicing and Accounting try every item, then name the ones that failed and why.
- Pop-ups in Accounting, Invoicing and Projects open above the navigation. The page tabs used to cover the top of the pop-up, including the Accounting form's Close button.
- Accounting summary cards keep their labels on small screens. They showed amounts with no names.
- The dashboard weather widget can ask for location again. `Permissions-Policy` blocked it for every site; it now allows this site only.

Known limits: Not checked in iOS Safari on a real device, including the notification panel.

Data impact: None. No migration, API or permission change.

Security impact: The browser may ask staff for their location on the dashboard. Camera, microphone, payment and USB stay blocked.

Testing done: Unit tests for bulk results and the header. Playwright tests for Invoicing and Accounting at 390, 820 and 1440px, and for the updated confirmation flows.

Rollback notes: Revert the change.

### 2026-12-21 — Invoice links last until 30 days after the due date, and can be resent

Feature/change name: Longer client invoice links and a "Resend link" action (owner decision, 21 Dec 2026).

What changed:

- Invoice links work through the 30th day after the due date. An invoice that is already overdue, or has no due date, gets 30 days from sending. Links were valid for 72 hours.
- `POST /api/invoices/:id/resend-link` (Admin only, tenant-scoped) emails a new link for `SENT`, `ACCEPTED` and `OVERDUE` invoices. The previous link stops working. If the email fails, the previous link is restored. A double click sends one email.
- Invoice emails show a credit line when the invoice has credit notes.
- Quotation links still last 72 hours.

Data impact: None. Links already sent keep their old expiry until resent. Changing a due date does not change an existing link; resend it.

Security impact: Anyone holding an invoice link can view that invoice for longer. Resending revokes the previous link. `INVOICE_LINK_RESENT` is audited without the token or email address.

Testing done: Unit tests for expiry, link rotation, double clicks, email failure, tenant scope and statuses. Playwright tests for the resend action.

Rollback notes: Revert the change. Longer links already issued keep their expiry.

### 2026-12-21 — Clients can pay from their invoice link (F-09)

Feature/change name: "Pay now" on the client invoice page.

What changed:

- `POST /api/invoices/view/:token/pay` returns a Paystack checkout for the invoice behind the link. The token is the only input. The server sets the invoice, amount (`total - creditedAmount - paidAmount`), currency and customer email.
- An open link is verified with Paystack and reused, including a partial link that staff created. If it was already paid, the payment is posted and the page shows it as paid. An unpaid link older than 24 hours is expired and replaced.
- Payment is refused while a Paystack payment is in review or reversed.
- The page shows the button only for GHS invoices in `SENT`, `ACCEPTED` or `OVERDUE` with a client email and at least GHS 1 owed, when Paystack is enabled.
- `Invoice.viewTokenIssuedByUserId` records who sent the link. The payment is recorded under that staff member, and the audit event `PAYSTACK_LINK_CREATED_BY_CLIENT` has actor type `client`.

Known limits:

- Links sent before this release have no recorded issuer, so they do not offer online payment until staff resend the link.
- After paying, Paystack shows the existing plain confirmation page, not the invoice.

Data impact: Additive migration `20261221090000_invoice_link_issuer`. Deploy it before the code.

Security impact: Adds an unauthenticated write path, bound to an unexpired link token and limited to 20 requests per 15 minutes. Provider errors are never shown to the client.

Testing done: Unit tests for each payment state. Postgres harness: three simultaneous requests create one checkout, and a confirmed payment posts once. Playwright tests for the client page. Not yet tested against Paystack test mode.

Rollback notes: Revert the code, then optionally drop the column.

Next step: Paystack test-mode acceptance on a preview environment.

### 2026-12-20 — Draft-only invoice deletion, one invoice-number allocator, invoice edit audit (F-04, F-05)

Feature/change name: Financial documents can no longer be hard-deleted, invoice numbers can no longer collide, and staff invoice changes are audited.

What changed:

- **Deletion (F-04).** `DELETE /api/invoices/:id` removes only unused `DRAFT` invoices. It runs under an invoice row lock and is refused with a code when there is a proposal or schedule link, any paid or ledger amount, payments, ledger entries, idempotency claims, Paystack intents, accounting entries or credit notes. Everything else must be archived. A deletion audit event records a snapshot with no client contact details. In Invoicing, the delete action shows only for drafts, and bulk delete skips non-drafts and reports them.
- **Numbering (F-05).** Every create path uses `allocateInvoiceNumber`: manual invoices, the accounting handoff, the legacy and structured proposal handoffs, and standalone receipt allocation. Each number is `INV-YYYYMM-OOO-NNNN`, taking the highest sequence + 1 under the organization row lock. This replaces `count + 1`, which repeated an existing number after any deletion. A staff-chosen duplicate returns `409 INVOICE_NUMBER_EXISTS`. An allocated number that collides with a manual one is retried.
- **Audit.** Invoice edits, status changes (including voids), and staff accept and decline write `INVOICE_UPDATED` or `INVOICE_STATUS_CHANGED`. They record before and after values for number, organization, status, currency, dates and amounts, and the line-item count. Client name, email, address and notes are recorded only as changed. Unchanged saves write nothing. Staff accept now uses a conditional update.

Data impact: None. No migration.

Security impact: Narrows destructive operations. Adds financial audit coverage without personal data.

Testing done: Unit tests for deletion blockers, numbering (allocation, conflict detection, retry) and the audit event builder. Postgres harness: 5 concurrent creates get 0001–0005; after deleting 0003, the next number is 0006; a real unique violation is detected; a requested duplicate returns 409; deletion is blocked by history.

Rollback notes: Revert the commits. No data cleanup is needed.

### 2026-12-20 — Invoice credit notes (F-07, owner decision N-4)

Feature/change name: Staff can reduce what a client owes on an issued invoice with an immutable credit note.

What changed:

- New `InvoiceCreditNote` model and `Invoice.creditedAmount`. The client owes `total - creditedAmount - paidAmount`. See `invoice-credit-notes.md`.
- `POST` and `GET /api/invoices/:id/credit-notes` are Admin only and tenant-scoped. They use idempotency keys, the invoice row lock, and a per-organization `CN-` number sequence.
- The payment ledger, Paystack links, standalone allocation, the notification badge, invoice email balances and invoice responses all use the credited total.
- Amendment carry-forward counts earlier invoices net of credit notes. The audit's scenario 3 (paid 1,000 of 1,500, revised to 1,200) is accepted after a 300 credit note. The staff workspace shows the credit needed.
- After a credit note, an invoice's total, currency, organization and number are locked, and it cannot be deleted.
- Invoice detail adds a "Credit notes" card and a "Credited" figure.

Data impact: Additive migration `20261220120000_invoice_credit_notes`. Existing invoices get `creditedAmount = 0`, so no balance changes.

Security impact: Admin-only routes. Tenant scope is applied server-side. No client contact data or free-text reason goes into audit metadata.

Testing done: Unit tests for validation, balance limits including payments awaiting verification, link and review blocks, status transitions, tenant scoping, idempotent replay and conflict, numbering, and amendment carry-forward. Postgres harness: concurrent credits cannot exceed the balance, payments cannot exceed the credited total, and the database rejects a non-positive amount.

Rollback notes: Revert the code first. Drop the table and column only if no credit note has been issued.

Next step: Optional "link existing invoice to proposal" for invoices raised outside the proposal schedule. Until then, those still require reconciliation.

### 2026-12-20 — Client invoice links respond to quotations only

Feature/change name: An issued invoice can no longer be declined, or accepted, by the client through its link.

What changed:

- `POST /api/invoices/view/:token/accept` and `/decline` now accept only `QUOTATION` invoices. Previously they also accepted `SENT`, which let a client decline an issued invoice.
- Answered quotations return "already been responded to". Any other status asks the client to contact the sender.
- The update is conditional on the status that was read, so a concurrent response or staff change is never overwritten, and a pending payment link still blocks it.
- Each response writes an `INVOICE_QUOTATION_ACCEPTED_BY_CLIENT` or `INVOICE_QUOTATION_DECLINED_BY_CLIENT` audit event. The link token and IP address are not logged.
- The client page shows the buttons only for quotations and labels an issued invoice "Awaiting payment".
- Staff accept and decline actions are unchanged.

Data impact: None. No migration.

Security impact: This narrows an unauthenticated, token-gated write path. Expiry and token checks are unchanged.

Testing done: Unit tests for the handler (allowed and refused statuses, races, expiry, unknown links, audit contents). Playwright tests for the client page with a quotation and with issued invoices.

Rollback notes: Revert the change. No data cleanup is needed.

Next step: F-04 and F-05, protecting financial documents from hard deletion and giving every create path one invoice-number allocator.

### 2026-12-20 — Double-collection guards and Paystack payments awaiting review

Feature/change name: No second payment while a Paystack link can still be paid, and no verified payment left unrecorded.

What changed:

- Manual payment recording and verification, financial invoice edits, archive, delete, and staff and public decline are refused while a Paystack link is pending.
- A Paystack-verified payment that the ledger refuses is now held as `NEEDS_REVIEW` with its reason. It produces one audit event and a badge count. The webhook stops retrying, and staff can retry posting or reconcile a refund.

Data impact: Additive migration `20261220090000_paystack_payment_review` adds two nullable columns to `DevErpPaystackPaymentIntent`. Existing rows are unchanged.

Security impact: All guards are enforced on the backend and scoped to the invoice's organization. The public decline response reveals no payment details. The review reason contains ledger messages only, with no customer data.

Testing done:

- Unit tests for the guard, the ledger fakes, the webhook acknowledgement and the notification badges.
- The disposable-PostgreSQL ledger harness covering:
  - review creation, concurrent replay without a duplicate alert, and blocked manual payments;
  - refunding a payment in review without ledger changes;
  - the database-level conditional update guard.
- A Playwright review-state flow.

Rollback notes: Revert the code first, then drop the two columns if required. Resolve any `NEEDS_REVIEW` links before rollback, because older code treats them as unrecognized.

Next step: F-06, so that the public invoice link can decline quotations only.

### 2026-12-20 — Paystack payment link cancellation, expiry and failed starts

Feature/change name: Unpaid payment links no longer block an invoice permanently.

What changed:

- Staff can cancel a pending link from **More actions**. Paystack is checked first, and a paid or in-progress link is refused.
- Verifying a link that is at least 24 hours old and that Paystack confirms is unpaid now marks it `EXPIRED`.
- A link that Paystack explicitly refuses to create is marked `FAILED` instead of staying `PENDING` forever.
- A payment that Paystack later verifies on a retired link is recorded, not rejected.

Data impact: No migration. New status values `CANCELLED`, `EXPIRED` and `FAILED` are used in the existing `DevErpPaystackPaymentIntent.status` string column. Existing records are unchanged.

Security impact: The new cancel route is authenticated, Admin-only, organization-scoped and covered by the existing `invoicing` capability route. Cancellation and expiry write audit events with no customer details.

Testing done:

- Unit tests for the gateway refusal and not-found classification, lifecycle rules, routes and settlement.
- A disposable-PostgreSQL ledger scenario covering cancel, refused start, a replacement link, a late payment on a cancelled link, and overpayment refusal on a retired link.
- A Playwright cancel flow.

Rollback notes: Revert the change. Links already marked `CANCELLED`, `EXPIRED` or `FAILED` stop blocking new links. After a rollback they still won't block, because only `PENDING` blocks, but the old validator would again reject a late payment on them.

Next step: P0-03, an exception queue for payments that are verified but cannot be posted, and a pending-link check for manual payments.

### 2026-10-17 — Proposal production-readiness re-audit

Feature/change name: Post-implementation validation and release-gate refresh

What changed: Re-ran the complete DEV ERP automated, browser, schema, security, build, and dependency checks from the pushed feature branch. No runtime behavior, migration, or production state was changed by the audit.

Data impact: None. All six additive proposal/payment/email migrations remain unapplied. No real proposal, invoice, payment, accounting entry, email, or AI request was created.

Security impact: The repository security scan passed. The workspace production dependency audit currently reports 85 findings (9 low, 51 moderate, 23 high, 2 critical); the critical Astro paths are outside DEV ERP, while unresolved DEV ERP production-tree findings remain. The guarded PostgreSQL rehearsal still cannot run because `DEV_ERP_TEST_DATABASE_URL` is unset.

Testing done: Full DEV ERP Node suite 324 passed and one guarded PostgreSQL test skipped (325 total); focused HTTP security 4/4 passed; clean Playwright 18/18 passed, including proposal admin/client/mobile coverage; ESLint, TypeScript, Prisma validate/generate, production build, security scan, and whitespace checks passed. The existing 514.93 kB vendor warning remains.

Rollback notes: Documentation-only audit update; no data or runtime rollback is required.

Next step: Provision an approved disposable PostgreSQL database, run the ordered migration/concurrency/recovery rehearsal, resolve or formally accept the dependency findings, verify production email/domain configuration in staging, and complete two-administrator financial workflow QA. Status remains **NOT READY**.

### 2026-10-17 — Proposal email delivery and private administrative copies

Feature/change name: Branded proposal Send/Resend and centralized DEV ERP email BCC

What changed: Added an idempotent published-proposal email endpoint, “Proposals By Nana” delivery and acceptance templates, fresh-token resend with post-success link rotation, safe access-link delivery metadata, audit events, builder recipient/message/expiry controls, and centralized production BCC to `DEFAULT_ADMIN_EMAIL` for human-facing DEV ERP email. Trello email-to-board remains excluded and non-production delivery remains rerouted through `EMAIL_FORCE_TO`.

Data impact: One additive migration extends `ProposalAccessLink`; it was not applied. Existing links remain readable and valid. Raw proposal tokens are never stored.

Security impact: Sending remains authenticated, Admin-only, capability/CSRF/tenant protected, and idempotent. Provider failures are categorized without returning secrets. Failed sends preserve the prior active client link; successful sends revoke older links.

Testing done: 43/43 focused proposal-email, route, BCC, schema, and UI tests passed. The full DEV ERP suite completed with 324 passing and the guarded disposable-PostgreSQL rehearsal intentionally skipped (325 total). ESLint, TypeScript, Prisma validate/generate, the production build, and whitespace checks passed; the existing 514.93 kB vendor warning remains. The workspace production dependency audit still blocks readiness with 85 findings (9 low, 51 moderate, 23 high, 2 critical). No live email, migration, or deployment was performed.

Rollback notes: Before applying the migration, revert the endpoint, template, UI, schema, and migration. After delivery metadata exists, roll forward rather than dropping link history.

Next step: Rehearse the ordered migrations and payment concurrency against an approved disposable PostgreSQL database, then resolve or formally accept the remaining dependency findings. Production status remains **NOT READY**.

### 2026-10-18 — Phase 6 immutable invoice payment ledger

Feature/change name: Immutable invoice payment ledger, verification, reconciliation, and database-integrity harness

What changed: Added pending invoice-payment workflow records, append-only database-protected ledger entries, operation-scoped idempotency claims and response replay, provider-scoped reference uniqueness, serializable transactions/invoice row locking, independent verification/rejection, full reversals, externally confirmed refund metadata, reconciliation adjustments, exact minor-unit balance enforcement, legacy opening-balance preservation, Accounting/invoice projections, audit events, reconciliation reporting, Invoicing history/actions, and a guarded disposable-PostgreSQL rehearsal test.

Why it changed: The former endpoint incremented `Invoice.paidAmount` and overwrote a cumulative Accounting entry without an individual receipt, verification state, idempotency key, database reference constraint, or reversal trail.

Files changed: Payment ledger service/tests, Prisma schema and `20261018090000_add_immutable_invoice_payment_ledger`, Invoicing UI/styles, capability mapping, root dependency override/lockfile, README, proposal plan, implementation notes, and `payment-ledger-phase6.md`.

Data impact: Additive migration only; not applied. Historical paid values are not converted. The first future ledger posting freezes an invoice's existing paid amount as a legacy opening balance. Posted ledger rows cannot be updated or deleted at the database level.

Security impact: Financial writes require authentication, Admin, Invoicing capability, CSRF, tenant scope, idempotency, serializable locking, and audit history. A recorder cannot verify their own payment unless a global administrator supplies an audited override reason. MoMo secrets/PINs are never accepted. Prisma's deepmerge and bundled-MySQL advisories remain open release gates; a MySQL-only transitive override was rejected because it caused broad workspace peer-resolution churn.

Testing done: 316 DEV ERP tests completed with 315 passing and the guarded real-PostgreSQL rehearsal intentionally skipped. The focused payment set has 6 passing tests plus that one skipped integration test. All existing proposal/invoice regressions, ESLint, TypeScript, Prisma format/validate/generate, production build, and whitespace checks pass; the existing >500 kB vendor warning remains. The real PostgreSQL harness did not run without `DEV_ERP_TEST_DATABASE_URL`, so no migration duration, real concurrency, or production-like database claim is made.

Rollback notes: Before any real postings, revert the application and unapplied migration. After ledger data exists, do not drop or rewrite ledger records; disable financial writes and roll forward with a reviewed compensating migration.

Next step: Run `test:payments:postgres` against a disposable loopback database with sanitized representative legacy data, review the reconciliation report, resolve/accept Prisma/deepmerge, and complete two-admin browser QA. Status remains **NOT READY**.

## Purpose

Track meaningful changes to Dev ERP, the fully live operational system in the Faako monorepo.

## Current app status

Fully live operational system with real operational data. Changes are production-sensitive, especially when they affect auth, API permissions, operational records, rent/payment records, customer/client data, reports, environment variables, database migrations, email workflows, or AI/productivity endpoints.

## Reusable change entry template

Date:
Feature/change name:
What changed:
Why it changed:
Files changed:
Data impact:
Security impact:
Testing done:
Rollback notes:
Next step:

## Entries

### Interactive proposal builder catalogue, client, and AI enhancements

Date: 2026-10-16
Feature/change name: Form-backed client selection, governed catalogue tiers, website rules, and bounded AI drafting
What changed: Added a reusable Faako combobox for searchable Faako form-submission clients with proposal-only manual snapshots; replaced proposal-native selects; added stable catalogue keys, configurable provider tiers and source freshness, separate provider/Faako charges, selected/configure states, and a catalogue administration route. Website Development now enforces one automatic included CMS row and UI/UX deliverables on the server and in the draft UI. Added summary refinement and once-per-revision editable Scope & Delivery generation through a server-only structured OpenAI endpoint with atomic audit-store claims and a ten-request per-user UTC-day quota.
Why it changed: Improve proposal authoring without creating a customer master, parallel quotation engine, untrusted pricing path, or uncontrolled AI spend.
Files changed: Dev ERP proposal contract/routes/client-option/AI services and tests; Prisma schema and `20261017090000_add_proposal_catalogue_tiers`; builder/client UI and tests; shared `@faako/ui` combobox; server/middleware/env documentation; proposal plan, README, implementation notes, and this log.
Data impact: Additive catalogue tier/system-key/source fields and nullable immutable proposal-item tier snapshots only. No migration was applied and no legacy proposal, quotation, invoice, payment, or accounting record was rewritten.
Security impact: Client options return a minimal field projection under auth/admin/Proposals capability. AI remains server-side, CSRF/rate-limit protected, input/output bounded, price-blind, audit claimed, idempotency-keyed, and limited to ten user requests per UTC day; provider failures still consume the claim.
Testing done: 308/308 Dev ERP tests, 51/51 focused proposal tests, 3/3 local Playwright proposal scenarios, ESLint, TypeScript, Prisma format/validate/generate, production build, and whitespace checks passed. The production dependency audit remains a release gate: the workspace reported 84 findings (9 low, 51 moderate, 22 high, 2 critical), including unrelated Astro-app findings and the documented DEV ERP Prisma/deepmerge path. No migration, production E2E, live OpenAI call, deployment, invoice, approval, or payment was performed.
Rollback notes: Remove the enhancement routes/UI and leave the additive migration unapplied. If later applied, retain tier and version snapshot rows for historical proposals; application rollback can leave the additive fields dormant.
Next step: Keep Phase 5 **NOT READY**. Rehearse all four proposal migrations in disposable PostgreSQL and independently resolve the payment-ledger and dependency gates before any production enablement.

### Interactive Proposals Phase 5 production-readiness review

Date: 2026-10-16
Feature/change name: End-to-end proposal QA, security hardening, and release decision
What changed: Audited the complete structured proposal path, added fixed-deposit configuration, hardened token pages with no-index responses and token-route CSRF compatibility, improved accepted-state/error/accessibility behavior, fixed a browser loading race found by Playwright, added a full client interaction/mobile browser test, and pinned patched `proxy-addr` and DOMPurify transitive versions. Added requirements traceability, QA evidence, security findings, defects, deployment/rollback steps, and operational guidance to the existing proposal plan.
Why it changed: Establish evidence-based production readiness without deploying, touching real commercial records, or hiding gaps in the existing invoice/payment infrastructure.
Files changed: Structured proposal pricing/contract/builder/client/routes/tests; CSRF middleware/tests; root dependency overrides/lockfile; proposal plan, README, implementation notes, and this progress log.
Data impact: None. All three proposal migrations remain unapplied. No proposal, approval, invoice, payment, accounting, project, or notification record was created in a real database.
Security impact: Fixed the critical Express `proxy-addr` dependency finding, pinned the jsPDF sanitizer, kept raw structured tokens hashed, added token-page indexing defenses, and verified tenant/admin/public-token boundaries. High Prisma-tooling advisories and legacy plaintext proposal tokens remain documented release risks.
Testing done: 294/294 Dev ERP tests, 50/50 focused proposal/security tests, 2/2 Playwright proposal tests, ESLint, TypeScript, Prisma validate/generate/schema diff, production build, and whitespace checks passed. Real PostgreSQL migration/concurrency testing was blocked by the lack of an isolated database/tooling environment.
Rollback notes: Revert the Phase 5 UI/security/test changes and narrow dependency overrides if necessary. Do not remove Phase 2–4 traceability schema after accepted or invoice-linked data exists; no database rollback is needed now because no migration was applied.
Next step: Status is NOT READY. Implement an immutable, idempotent manual-payment ledger with method/reference/reversal support; resolve or formally accept remaining high Prisma supply-chain findings; then run the ordered migrations and concurrent end-to-end workflow against disposable PostgreSQL before a controlled internal rollout.

### Interactive Proposals Phase 4 acceptance, billing, and invoice integration

Date: 2026-10-16
Feature/change name: Auditable client acceptance and accepted-schedule finance handoff
What changed: Added exact immutable-version acceptance with stored selections, authoritative shared-pricing snapshot, scope/deliverables, terms version, identity, explicit consent, server time, hashed idempotency, serializable status transition, audit events, and best-effort existing-email confirmation. Added derived sent/viewed/change-requested lifecycle states, explicit transactional withdrawal/link revocation, billing schedule state and recurring dates, idempotent accepted-event-to-draft-invoice generation with direct traceability, recoverable billing errors, pause/resume/cancel controls, invoice payment/balance visibility, and unique tenant-scoped project handoff with optional deliverable tasks.
Why it changed: Complete the proposal-to-invoice and project-delivery handoff while retaining Invoice/Accounting as the financial source of truth and preserving all legacy `QUOTATION` behavior.
Files changed: apps/dev-erp/prisma/schema.prisma and migrations/20261016090000_add_proposal_acceptance_billing/migration.sql; backend/proposals/structuredProposal.routes.js, proposalContract.js, and tests; backend/server.js; src/pages/Proposals/InteractiveProposalClient.jsx, StructuredProposalWorkspace.jsx, StructuredProposal.css, and UI tests; apps/dev-erp/.env.example; apps/dev-erp/README.md; and Dev ERP proposal/implementation/progress documentation.
Data impact: Additive enum values, nullable/ defaulted columns, indexes, and foreign keys only. No migration was applied; no legacy record was converted; no production proposal, invoice, payment, accounting, project, or notification record was created.
Security impact: Public acceptance requires the version-bound hashed token, link validity, exact version, explicit consent, and server-side selection/pricing validation. Admin billing/project/withdrawal routes retain authentication, Proposals admin capability, CSRF, and authoritative tenant scope. Raw tokens/idempotency keys and submitted totals are not trusted or stored.
Testing done: Focused acceptance, mismatch, notification-failure, invoice idempotency/failure recovery, withdrawal, project tenant linkage, pricing, compatibility, schema, and UI tests plus complete Dev ERP tests, Prisma validation/generation, lint, typecheck, production build, and whitespace checks. Final counts are recorded in the completion handoff.
Rollback notes: Disable structured Phase 4 actions first, preserve accepted snapshots and generated invoice/project references, then revert application routes/UI. Reverse the Phase 4 migration only after confirming no structured acceptances, billing invoices, or accepted-project links must be retained. No database rollback is currently needed because the migration was not applied.
Next step: Review and deploy the three additive migrations in order to an isolated environment, then add a durable general notification outbox, method-level invoice payment ledger if approved, leased recurring scheduler, formal change orders/signatures, and optional verified Paystack collection as separate phases.

### Interactive Proposals Phase 3 builder and client experience

Date: 2026-10-16
Feature/change name: Structured proposal administration and secure interactive client review
What changed: Replaced the `/proposals` landing workflow with a searchable structured management view and responsive six-step builder; connected catalogue/package selection, full item configuration, server-reconciled live pricing, immutable publication, version activity, link creation/revocation, duplication, owner/expiry/request visibility, and client-request triage. Added a branded public token route for fixed/optional service review, permitted quantity changes, recalculated totals, progressive scope disclosure, questions, revisions, decline, and version metadata. Added typed/idempotent client messages, public-route throttling, audit events, and a small additive message-kind migration while retaining all legacy proposal and invoice quotation paths.
Why it changed: Deliver the Phase 3 configuration and review experience on the approved Phase 2 aggregate/version/pricing foundation without introducing a parallel quotation system or prematurely enabling financial side effects.
Files changed: apps/dev-erp/src/App.jsx; apps/dev-erp/src/pages/Proposals/StructuredProposalWorkspace.jsx, InteractiveProposalClient.jsx, StructuredProposal.css, structuredProposalDraft.js and tests; apps/dev-erp/backend/proposals/structuredProposal.routes.js and tests; apps/dev-erp/backend/commercial/pricing.test.js; apps/dev-erp/backend/server.js; apps/dev-erp/.env.example; apps/dev-erp/prisma/schema.prisma; apps/dev-erp/prisma/migrations/20261015090000_add_proposal_client_message_kind/migration.sql; apps/dev-erp/README.md; and existing Dev ERP proposal/progress/implementation documentation.
Data impact: Additive enum/columns/index only. Neither proposal migration was applied, no legacy row was converted, and no approval, invoice, payment, or accounting record was created.
Security impact: Internal routes retain authenticated Proposals capability/admin enforcement and tenant scoping. Public routes require a hashed, version-bound, unexpired, unrevoked token and have a dedicated rate limit. Published definitions are immutable, prices are server-recalculated, internal notes/source snapshots stay private, and client idempotency keys are access-link-scoped and hashed.
Testing done: Focused pricing, package, schema, catalogue, state, tenant, token, message-idempotency, request-resolution, and migration tests; full Dev ERP tests; Prisma format/validate/generate; lint; typecheck; production build; and whitespace checks. Exact final counts are recorded in the completion handoff.
Rollback notes: Restore the legacy `/proposals` component route, remove the new structured/client UI and Phase 3 endpoints, and revert the Phase 3 schema/migration. The migration was not applied, so no database rollback is currently required. If deployed later, reverse it only after preserving any question/revision/decline classifications.
Next step: Phase 4 must implement verified client acceptance evidence and transactional, idempotent proposal-version/billing-schedule invoice generation. A general proposal notification/reminder channel and authoritative customer master also require separate reviewed foundations.

### Interactive Proposals Phase 2 structured foundation

Date: 2026-10-14
Feature/change name: Structured proposal compatibility, catalogue, immutable versions, and client configuration foundation
What changed: Added a backward-compatible structured commercial contract and legacy adapter; additive Prisma models for catalogue items/dependencies, reusable packages, proposal versions/items, client selections, revision requests, approval snapshots, billing schedules, access links, and optional project linkage; tenant-scoped catalogue/package/version routes; draft-only version editing and immutable publication; hashed expiring/revocable version access links; token-scoped read, selection, and revision-request routes; and prepared-only approval snapshots. Extended the shared pricing service for one-time, recurring, usage, included, client-direct, pass-through, tax, discount, deposit, and milestone calculations.
Why it changed: Establish the data and API compatibility layer needed by the future admin proposal builder and interactive client experience while retaining Proposal as the commercial aggregate and Invoice as the issued financial record.
Files changed: apps/dev-erp/backend/commercial/pricing.js and tests; apps/dev-erp/backend/proposals/proposalContract.js, structuredProposal.routes.js, and tests; apps/dev-erp/backend/auth/accessConfig.js and tests; apps/dev-erp/backend/server.js; apps/dev-erp/prisma/schema.prisma; apps/dev-erp/prisma/migrations/20261014090000_add_structured_proposal_foundation/migration.sql; apps/dev-erp/README.md; docs/apps/dev-erp/proposal-module-plan.md; docs/apps/dev-erp/progress-log.md; docs/apps/dev-erp/implementation-notes.md.
Data impact: Additive schema and migration only. No database migration was applied, no legacy proposal/invoice record was converted, and no invoice/payment/accounting record was created or changed.
Security impact: Backend organization scope remains authoritative. Catalogue/package/version writes require authenticated proposal admin access. Public structured routes require an unexpired, unrevoked version token; only its SHA-256 hash is persisted. Internal notes are omitted from public payloads and submitted totals are ignored.
Testing done: Prisma format/validate/generate and 28 focused pricing, compatibility, catalogue, version-state, tenant-isolation, token-hash, approval-foundation, schema, and capability tests passed. Full Dev ERP validation results are recorded in the completion handoff.
Rollback notes: Revert the structured route registration/compatibility hook, proposal backend files, additive schema/migration, access matcher, pricing extensions, and documentation. Because the migration was not applied, no database rollback is currently required. If later deployed, reverse only after confirming new structured proposal records are disposable.
Next step: Build the admin catalogue/package manager and six-step structured proposal builder, then the interactive client UI. Acceptance and invoice generation require a separate transactional/idempotent finance phase.

### Interactive Proposals architecture audit and shared pricing foundation

Date: 2026-10-14
Feature/change name: Interactive Proposals audit and commercial calculation extraction
What changed: Audited Dev ERP proposal, invoice/quotation, payment, accounting, project, client-link, PDF, permissions, audit, and AI foundations before schema work. Recorded the existing flow, duplication risks, compatibility strategy, proposed additive data/API changes, and file-level phased plan in the existing proposal architecture document. Extracted invoice line parsing, rounding, tax, discount, and total calculation from the server monolith into `backend/commercial/pricing.js`, using integer minor-unit arithmetic behind the existing invoice API compatibility wrapper, and added focused unit tests.
Why it changed: The Interactive Proposals redesign must reuse the existing Proposal and Invoice foundations and must not create a second quotation or pricing system. This establishes one calculation boundary before structured proposal items, versions, approvals, or billing schedules are introduced.
Files changed: apps/dev-erp/backend/commercial/pricing.js, apps/dev-erp/backend/commercial/pricing.test.js, apps/dev-erp/backend/server.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md.
Data impact: None. No schema, migration, backfill, proposal content, invoice, payment, accounting, project, token, or PDF record is changed. Existing API shapes and invoice-specific error wording remain compatible.
Security impact: Neutral-to-positive. No public route, auth, CSRF, permission, token, or tenant-scope behavior changes. Server-owned pricing remains authoritative, and the extracted service provides a reusable boundary for later proposal recalculation.
Testing done: Focused commercial-pricing and invoice-payment tests passed with 8 tests. `node --check` passed for the extracted pricing service and the server. The full Dev ERP suite passed with 253 tests after allowing its HTTP security tests to bind a temporary localhost port. Dev ERP lint, typecheck, production build, and affected-file whitespace checks passed. The build retained its existing large-chunk advisory.
Rollback notes: Restore the local invoice pricing helpers in `backend/server.js`, remove `backend/commercial/pricing.js` and its tests, and revert the documentation updates. No data rollback is required.
Next step: Define and test the structured proposal draft contract and compatibility adapter, then introduce the reviewed additive version/catalogue/approval/billing migration before replacing the admin builder.

### System Health incident response Phase 3

Date: 2026-07-31
Feature/change name: Operational alerting and incident management
What changed: Added persisted configuration-driven alert rules, deterministic restart-safe deduplication/cooldowns, in-app/email delivery state and bounded retries, controlled incident acknowledgement/assignment/notes/resolution/closure/reopening, complete structured timelines, ordered escalation policies, maintenance-window suppression while checks continue, response/resolution target calculation and breach records, recovery notifications, safe PDF/CSV exports, unread notifications, granular action capabilities, organization/platform boundaries, and a responsive incident-response extension to the existing System Health dashboard.
Why it changed: Convert Phase 2 monitoring observations into a secure operational response workflow without redesigning the monitoring dashboard.
Files changed: Additive Prisma schema/development migration; monitoring alerts/incidents/maintenance modules and tests; server composition; environment example; System Health hook/components/config/styles/tests; README and documentation.
Data impact: Additive incident-response tables and nullable MonitoringIncident columns only. The migration was created but not applied to production. No cleanup or destructive migration was added.
Security impact: Positive. Channel configuration is encrypted at rest; serializers/exports/logs omit secrets; action capabilities, organization scope, explicit global-admin boundaries, CSRF, rate limits, validated assignees/targets, safe provider errors, and auditing are enforced. WhatsApp/webhooks remain disabled.
Testing done: Prisma validation/generation, all 243 Dev ERP tests, full lint, typecheck, production build, focused syntax/whitespace checks, security scan, and responsive light/dark browser QA passed. The repository security gate was run and remains blocked only by unrelated pre-existing missing `appSystem.js` files in Faako Website and TTNGH.
Rollback notes: Set `MONITORING_ALERTS_ENABLED=false` first. Revert Phase 3 route/composition/UI integration, then reverse the additive migration only after confirming alert, timeline, maintenance, notification, and incident-response records are disposable.
Next step: Review and deploy the development migration, configure a dedicated encryption key, verify scope boundaries with alerts disabled, then enable alerts on one monitoring instance.

### System Health operational monitoring Phase 2

Date: 2026-07-31
Feature/change name: Persistent monitoring engine and live dashboard integration
What changed: Added configuration-driven monitoring services, additive Prisma models/migration, HTTP/database/DNS/SSL/TCP/worker checkers, bounded process-local scheduling, persistent minimized check results, threshold-based incident open/recovery, dependency-effective statuses, fixed-width server aggregation for 1h/24h/7d/30d, latency and uptime metrics, weighted health scoring with coverage suppression, authenticated APIs, capability enforcement, administrator-only rate-limited/audited manual checks, and 30-second visibility-aware frontend polling. Phase 1 layout and dashboard timeline language remain intact; staging references were removed.
Why it changed: Make the System Health dashboard operational with real server-owned observations while preserving security boundaries and UI compatibility.
Files changed: Dev ERP Prisma schema/development migration, monitoring backend/checkers/tests, server composition/access configuration/env example, System Health data hook/config/components/page/styles/tests, README, and Dev ERP documentation.
Data impact: Additive monitoring tables only. The migration was created but not applied to production. No cleanup or destructive retention job was added.
Security impact: Positive. Targets remain server-side and registry-controlled; responses/logs are minimized and redacted; no arbitrary target endpoint exists; reads require auth plus System Health capability; writes additionally require Admin, CSRF, rate limiting, and auditing.
Testing done: Prisma validation/generation, full lint, typecheck, production build, security scan, syntax/whitespace checks, focused monitoring tests, and the full 225-test Dev ERP suite passed. Desktop/mobile browser QA passed with all six categories, no horizontal overflow, range switching, the service drawer/P95 view, and administrator manual checks. The repository-wide security gate was also run and remains blocked only by unrelated pre-existing missing `appSystem.js` files in `apps/faako-website` and `apps/ttngh`.
Rollback notes: Disable `MONITORING_ENABLED`, revert the monitoring route/composition/frontend integration, then reverse the additive migration only after confirming monitoring records are disposable.
Next step: Review and deploy the development migration, configure trusted targets, enable one API instance initially, and verify Unknown-to-Healthy transitions before expanding coverage.

### System Health enterprise dashboard Phase 1

Date: 2026-07-31
Feature/change name: System Health enterprise monitoring UI refresh
What changed: Rebuilt `/system-health` as a configuration-driven monitoring dashboard with a platform score, five summary cards, search/environment/status/category/provider filters, four functioning history ranges, seven requested dashboard sections, adjacent status blocks with keyboard-accessible telemetry, grouped service rows, latency/status badges, empty/loading foundations, dependencies, incidents, and an accessible service-detail drawer. Updated Dashboard System Status and website/portal health cards to use the same block-history language and link to the full route.
Why it changed: Provide a dense enterprise operations view inspired by modern observability products while keeping the Faako visual system, responsive behavior, dark-mode tokens, and existing routes.
Files changed: System Health page, components, configuration, CSS, and tests; Dashboard page/CSS; Dev ERP README and documentation.
Data impact: None. System Health Phase 1 uses deterministic demo data and no migration.
Security impact: None. No auth, permission, API, backend, secret, or monitoring request behavior changed.
Testing done: Focused System Health tests, affected-file ESLint, production build, diff/whitespace verification, and responsive route review.
Rollback notes: Revert the System Health Phase 1 files and Dashboard timeline imports/rendering. No data rollback is required.
Next step: Adapt real monitoring observations to the documented service model, add historical storage/SLO calculations, and connect manual checks only after a separate backend/security review.

### Server-only Trello delivery

Date: 2026-07-23
Feature/change name: Safer Trello task delivery
What changed: Replaced the runtime Trello API-key/token connection flow with one-way email-to-board delivery using a private server environment variable and the existing server-side Resend provider. Removed the Trello setup panel from Projects; task creation sends one card email automatically, while failed delivery remains visible and retryable on the task.
Why it changed: Trello credentials and its private email-to-board address should not be collected or exposed in the frontend.
Files changed: Dev ERP Trello backend composition/service/routes/tests, project task UI and tests, env example, README, and Dev ERP documentation.
Data impact: No schema migration. Existing task sync fields record delivery state. Existing encrypted Trello connection rows are no longer read by the runtime and are left untouched for a separately approved cleanup.
Security impact: Positive. The browser no longer accepts Trello API keys, tokens, application secrets, or the email-to-board address. The legacy credential configuration and webhook routes are not registered in the active server composition. The email address remains a capability secret and must stay in server environment configuration.
Testing done: Backend syntax checks, focused Trello tests, Dev ERP lint, typecheck, production build, full Dev ERP test suite (199 tests), and affected-file whitespace checks passed.
Rollback notes: Restore the prior Trello client composition and setup panel only if bidirectional sync is required before a server-side OAuth flow is available. No database rollback is required.
Next step: Configure `TRELLO_EMAIL_TO_BOARD_ADDRESS`, `TRELLO_EMAIL_FROM_EMAIL`, `TRELLO_EMAIL_BOARD_NAME`, and `TRELLO_EMAIL_LIST_NAME` in the Dev ERP server environment, then revoke the previously used Trello token after confirming email delivery.

### Security headers before JSON parsing

Date: 2026-07-18
Feature/change name: Parser-error security-header coverage
What changed: Moved the existing Dev ERP shared security-header middleware ahead of `express.json` while preserving the versioned API alias, CORS position, 1 MB limit, Trello raw-body capture, request logging, rate limiting, CSRF, capability checks, routes, and centralized error handling. Added HTTP-level tests for normal responses, malformed JSON, oversized JSON, CORS rejection, and middleware progression.
Why it changed: JSON parser failures occurred before the normal security headers were installed, so malformed and oversized JSON responses could miss the API header baseline.
Files changed: apps/dev-erp/backend/http/app.js, apps/dev-erp/backend/http/app.test.js, apps/dev-erp/package.json, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/platform/security-status.md.
Data impact: None. No schema, migration, seed, project, task, booking, appointment, accounting, rent, invoice, user, or integration data changed.
Security impact: Positive. Normal, malformed, and oversized JSON responses now retain CSP, frame protection, and content-type protection without exposing internal production error details.
Testing done: Focused HTTP middleware tests passed with 4 tests. Full Dev ERP tests passed with 196 tests. TypeScript check, changed-file ESLint, production build, repository security scan, and security gate passed. Full Dev ERP lint retains one pre-existing unrelated unused `project` variable in `backend/faakoOnboarding/faakoOnboarding.routes.js:1219`.
Rollback notes: Restore the prior middleware order only if an unexpected integration dependency is proven; keep CORS before headers and preserve Trello raw-body capture and the 1 MB parser limit.
Next step: Browser/API-smoke a normal authenticated request and inspect malformed and oversized JSON responses after deployment.

### Module run-through, finance handoff, and Projects Kanban

Date: 2026-07-04
Feature/change name: Module run-through, finance handoff, and Projects Kanban
Apps affected: Dev ERP
What changed: Rechecked Dev ERP AI/productivity fetch ownership, monitored-app coverage, frontend route access, backend capability mappings, and the Accounting/Invoicing boundary. Added a persisted Accounting-to-Invoicing handoff for manual revenue entries only, with invoice draft/paid invoice creation, a line item, aligned `AccountingEntry.invoiceNumber`, audit logging, and an Invoicing link in the Accounting UI. Added the authenticated Projects module with module registry/navigation access, `/api/projects` CRUD, Prisma `Project` persistence, personal/external project types, five Kanban stages, draggable cards, button-based stage movement, create/edit modal, admin org filtering, and focused access tests.
Why it changed: Dev ERP needed a current module run-through, stronger communication between Accounting and Invoicing, and a project hub for both personal and external work.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/backend/auth/accessConfig.js, apps/dev-erp/backend/auth/accessConfig.test.js, apps/dev-erp/prisma/schema.prisma, apps/dev-erp/prisma/migrations/20260704000000_add_projects_module/migration.sql, apps/dev-erp/src/App.jsx, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/pages/Accounting/Accounting.jsx, apps/dev-erp/src/pages/Projects/*, apps/dev-erp/src/utils/moduleAccess.js, apps/dev-erp/src/utils/moduleAccess.test.js, apps/dev-erp/src/index.css, apps/dev-erp/README.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/progress-log.md.
Data impact: Additive Dev ERP migration for `Project` plus project enums and indexes. Existing accounting rows remain compatible. Future manual revenue invoice handoffs create `Invoice` and `InvoiceLineItem` records and update the source entry's `invoiceNumber`; expense entries are blocked from invoice creation.
Security impact: Positive. Projects API is authenticated, organization-scoped, and protected by the `projects` capability. AI/productivity remains server-owned with auth/capability/CSRF/rate-limit/key-validation boundaries. The accounting invoice handoff preserves authenticated organization scoping and rejects unsupported entry types.
Testing done: `node --check apps/dev-erp/backend/server.js`; `pnpm --filter @faako/dev-erp run db:generate`; focused backend/frontend tests for access, AI productivity, monitoring, and invoice payment summary passed; `pnpm run monitoring:check` passed with 10 registered app workspaces and 14 monitored app surfaces; `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/dev-erp run test` passed with 125 tests; `pnpm --filter @faako/dev-erp run typecheck`; affected-file `git diff --check`.
Rollback notes: Revert the Projects route/nav/API/schema/migration/page/test changes and remove the Projects module from capability maps. Revert the Accounting invoice-handoff route/UI changes if Accounting should return to detached PDF composition. If project records or accounting-created invoice drafts exist after deployment, handle those records through a reviewed forward migration or operational cleanup rather than deleting data blindly.
Next step: Apply the Dev ERP migration in the target environment, then smoke-test `/projects` drag/drop and restricted access plus Accounting revenue-to-invoice handoff on desktop and mobile.

### Project metadata and module-settings direction refresh

Date: 2026-06-25
Feature/change name: Project metadata and module-settings direction refresh
What changed: Updated shared project registry and ByNana portfolio project descriptions so Dev ERP is described with its current registry-driven module foundation, proposals workflow, Faako onboarding review module, and production-sensitive operating model. Added implementation notes clarifying that Odoo-style module selection and editable operational templates should become database-backed settings with backend capability enforcement and audit logs before they control live routes or payment/receipt text.
Why it changed: Dev ERP and the public portfolio should reflect the current system accurately while keeping future editable-module/settings work explicit and safe.
Files changed: packages/config/src/projectRegistry/projectRegistry.js, apps/bynana-portfolio/src/content/projectDetails.js, apps/bynana-portfolio/src/pages/Home.jsx, apps/bynana-portfolio/src/pages/Projects.jsx, apps/bynana-portfolio/src/pages/Resume.jsx, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md.
Data impact: None. Documentation and public-safe metadata/content only.
Security impact: Positive documentation clarity. No Dev ERP routes, permissions, schema, auth, payment, rent, invoice, report, or operational data behavior changed.
Testing done: ByNana content lint passed. `pnpm run project-registry:check` passed.
Rollback notes: Revert the metadata/content/docs changes if the public presentation needs a different wording pass.
Next step: Design org-scoped module settings and editable template settings as backend-owned configuration before wiring any admin-facing toggles.

### Faako onboarding management module

Date: 2026-06-18
Feature/change name: Faako onboarding management module
Apps affected: Dev ERP, Faako API
What changed: Added a protected Dev ERP `Faako Onboarding` module with sidebar/mobile navigation, module access routing, backend `/api/faako-onboarding` endpoints, a filterable shared ERP table, and a lightbox detail workflow for Faako Website onboarding/client setup submissions. Detail view shows full wizard responses with blank answers as `N/A`, email delivery metadata, PDF-summary metadata, activity timeline, status updates, assigned owner, and internal notes. Added focused backend serializer/access tests and a mocked Playwright list/detail/save workflow test.
Why it changed: Dev ERP is now the internal management system for Faako Website onboarding and client setup submissions without changing the public Faako form submission, email, or PDF flow.
Files changed: apps/dev-erp/backend/faakoOnboarding/faakoOnboarding.routes.js, apps/dev-erp/backend/server.js, apps/dev-erp/backend/auth/accessConfig.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/utils/moduleAccess.js, apps/dev-erp/src/pages/FaakoOnboarding/*, apps/dev-erp/tests/e2e/faako-onboarding.spec.js, apps/dev-erp/playwright.config.js, apps/faako-api/prisma/schema.prisma, apps/faako-api/src/signup.cjs, docs and package metadata.
Data impact: No Dev ERP schema migration. Faako API adds a forward-only `SignupRequest` migration for management fields and status enum values. Existing public submissions remain compatible, and the Faako signup handler checks column availability before writing new metadata.
Security impact: Positive. The new Dev ERP API is authenticated/admin-protected and covered by the `faako-onboarding` module capability. Public Faako Website routes remain unchanged and do not expose internal notes, owner assignments, timeline metadata, or management status edits.
Testing done: `node --check` passed for Dev ERP onboarding routes, Dev ERP server, Faako API signup, and Faako API server. Focused onboarding/access tests passed with 12 tests. `pnpm --filter @faako/dev-erp run test` passed with 124 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run typecheck` passed. `pnpm --filter @faako/dev-erp run build` passed. `pnpm --filter @faako/dev-erp run test:e2e` passed with 1 Playwright test after rerunning with elevated local-server permission for port binding. `pnpm --filter @faako/faako-api exec prisma validate` passed. `node --test apps/faako-api/src/demoAccess.test.mjs` passed with 3 tests. `git diff --check` passed for affected files. Faako API lint remains blocked because that workspace does not install/configure `eslint`.
Rollback notes: Remove the Dev ERP route/nav/module/API/page/test additions and revert the Faako API signup metadata writes. If the Faako API migration has already deployed, leave the additive columns/enum values in place or remove them only through a separately reviewed forward migration.
Next step: Deploy/apply the Faako API migration, set Dev ERP `FAAKO_DATABASE_URL` to the intended Faako API database, then smoke-test the live table filters, lightbox detail, status/owner/notes save, and email/PDF metadata display.

### Shared app update notice shell adoption

Date: 2026-06-15
Feature/change name: Shared app update notice shell adoption
Apps affected: Dev ERP, shared UI package
What changed: Mounted `AppUpdateNotice` from `@faako/ui` in the Dev ERP app shell. The notice is enabled in production, can be tested locally with `VITE_ENABLE_APP_UPDATE_NOTICE=true`, and prompts users to refresh when a newer deployed frontend bundle exists without auto-reloading active operational work.
Why it changed: Dev ERP is live with real data, so Git deploys should not interrupt in-progress admin edits, reports, invoices, rent/payment work, proposals, or sync review tasks.
Files changed: apps/dev-erp/src/App.jsx, apps/dev-erp/README.md, packages/ui/src/components/AppUpdateNotice.tsx, packages/ui/src/ui.css, packages/ui/README.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md.
Data impact: None.
Security impact: Same-origin frontend shell check only. No auth, CSRF, cookie, permission, database, payment, report, customer, or operational record behavior changed.
Testing done: `git diff --check` passed at repo level. Shared update-notice validation is covered by the platform entry; full cross-app builds were not run in this pass.
Rollback notes: Remove the `AppUpdateNotice` import/render from Dev ERP and revert shared UI/docs changes. No data rollback required.
Next step: After deployment, leave an edit form open during a frontend redeploy and confirm the prompt appears without forced navigation.

### API monitoring and terminal log streams

Date: 2026-06-08
Feature/change name: API monitoring and terminal log streams
Apps affected: Dev ERP, @faako/config
What changed: Added `dev-erp-api` as a registry-driven API monitoring surface for `https://api.dev.nanaabaackah.com` with `/healthz` and `/api/public/trust-stats`, removed Dev ERP API health from website page monitoring, and made Dashboard/System Health derive API rows from the shared monitoring payload. Audit Logs now returns Railway webhook diagnostics, counts Railway events separately, accepts webhook secrets through bearer/query/common secret headers, handles common nested Railway payload envelopes, and renders recent incidents/recent activity through a terminal-style live log stream. Dashboard Activity now uses the same terminal-style log stream with lightweight polling.
Why it changed: The Dev API was hardcoded as healthy instead of being checked like the other API surfaces, and Railway events could disappear from the UI when webhook configuration drifted or payload envelopes changed. The log views also looked like ordinary tables/timelines instead of operational logs.
Files changed: packages/config/src/monorepoApps/appRegistry.js, packages/config/src/monorepoApps/appRegistry.test.js, packages/config/README.md, apps/dev-erp/backend/server.js, apps/dev-erp/src/components/TerminalLogStream/TerminalLogStream.jsx, apps/dev-erp/src/components/TerminalLogStream/TerminalLogStream.css, apps/dev-erp/src/pages/AuditLogs/AuditLogs.jsx, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/SystemHealth/SystemHealth.jsx, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/index.css, apps/dev-erp/.env.example, apps/dev-erp/README.md, README.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/pre-deploy-checklist.md, docs/apps/dev-erp/progress-log.md.
Data impact: No schema, migration, seed, or backfill change. Existing audit log records remain compatible. New Railway webhook deliveries continue to create `AuditLog` records through the existing table.
Security impact: Positive. Railway webhook secrets remain server-side only. The webhook still rejects missing or mismatched secrets, but now accepts several standard secret placements to reduce deployment drift. API monitoring exposes only health/status metadata, not secrets.
Testing done: `node --check apps/dev-erp/backend/server.js` passed. `pnpm --filter @faako/config exec node --test src/monorepoApps/appRegistry.test.js` passed with 4 tests. `pnpm run monitoring:check` passed with 10 registered app workspaces and 14 monitored surfaces. Live read-only checks confirmed `https://api.dev.nanaabaackah.com/healthz` and `/api/public/trust-stats` return JSON, REEBS API health returns JSON headers, and the Faako marketing host returns SPA HTML for API-like paths, so Faako API monitoring now stays unconfigured until `FAAKO_API_BASE_URL` or `FAAKO_API_URL` points at a real API host. `pnpm --filter @faako/dev-erp run test` passed with 117 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `git diff --check` passed.
Rollback notes: Revert the `dev-erp-api` registry surface, dashboard/system-health API row changes, Railway webhook diagnostics/secret handling, terminal log component adoption, env/docs updates, and tests. No data rollback is required.
Next step: After deployment, confirm System Status shows `api.dev.nanaabaackah.com` under API surfaces, verify `/healthz` and `/api/public/trust-stats` return API JSON through the custom hostname, and send one Railway test webhook with the configured secret to confirm the live terminal stream receives it.

### Dev ERP GHS display currency normalization

Date: 2026-06-08
Feature/change name: Dev ERP GHS display currency normalization
Apps affected: Dev ERP
What changed: Added shared Dev ERP display currency helpers and wired Accounting, Dashboard accounting summaries, Invoicing, Rent, public invoice views, browser invoice PDFs, scheduled accounting reminders, rent emails, invoice emails, public trust stats, and weekly report paid-revenue totals to display financial figures as GHS. CAD source amounts can hydrate through a backend-only currency API and fall back to `CAD_TO_GHS_RATE`/`VITE_CAD_TO_GHS_RATE`. Added environment documentation and tests for conversion, formatting, backend rate parsing, API URL handling, and browser-visible env allow-list coverage.
Why it changed: Expenses and other figures were showing mixed CAD/GHS values. The operational UI, reports, and emails now present one display currency while preserving existing source currencies and persisted records.
Files changed: apps/dev-erp/shared/displayCurrency.js, apps/dev-erp/shared/displayCurrency.test.js, apps/dev-erp/src/utils/displayCurrency.js, apps/dev-erp/backend/utils/displayCurrency.js, apps/dev-erp/backend/utils/currencyRateService.js, apps/dev-erp/backend/utils/currencyRateService.test.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/pages/Accounting/Accounting.jsx, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/Invoicing/Invoicing.jsx, apps/dev-erp/src/pages/Rent/Rent.jsx, apps/dev-erp/src/pages/InvoiceView/InvoiceView.jsx, apps/dev-erp/src/utils/invoicePdf.js, apps/dev-erp/backend/server.js, apps/dev-erp/backend/accountingScheduledReminderEmailTemplate.js, apps/dev-erp/backend/invoiceEmailTemplate.js, apps/dev-erp/backend/rentMonthlySummaryEmailTemplate.js, apps/dev-erp/backend/rentPaymentRecordedEmailTemplate.js, apps/dev-erp/backend/security/envExposure.test.js, apps/dev-erp/.env.example, apps/dev-erp/README.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md.
Data impact: No schema, migration, seed, backfill, or persistence change. Accounting entries, rent tenants/payments, invoices, paid amounts, source currencies, public tokens, proposal invoice handoff, and Paystack configuration remain stored as before.
Security impact: No auth, CSRF, cookie, permission, capability, or organization-scoping change. Currency API keys remain backend-only; `/api/currency/display-rate` returns only the non-secret CAD->GHS display rate. `VITE_CAD_TO_GHS_RATE` is intentionally browser-visible and contains no secret value.
Testing done: `pnpm --filter @faako/dev-erp run test` passed with 117 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `node --check apps/dev-erp/shared/displayCurrency.js`, `node --check apps/dev-erp/backend/utils/displayCurrency.js`, `node --check apps/dev-erp/backend/utils/currencyRateService.js`, and `node --check apps/dev-erp/backend/server.js` passed. `git diff --check -- apps/dev-erp docs/apps/dev-erp` passed.
Rollback notes: Revert the display currency helpers, frontend/backend formatter imports, weekly report revenue reducer, env example additions, env exposure allow-list change, and documentation updates. No data rollback is required because persisted amounts and currencies are unchanged.
Next step: Configure `CURRENCY_API_URL` and `CURRENCY_API_KEY` on Railway, keep fallback rates populated, then smoke-test Accounting, Dashboard, Invoicing, Rent, public invoice view, invoice PDF export, public trust stats, and scheduled finance/rent email previews.

### Dev ERP module run-through and access alignment

Date: 2026-06-07
Feature/change name: Dev ERP module run-through and access alignment
Apps affected: Dev ERP
What changed: Completed a full route/module/API pass across Dev ERP. Tightened restricted frontend route access so custom module-scoped users can only open allowed module routes and are redirected to their first allowed module instead of always `/dashboard`. Preserved the rent-only `/dashboard` landing. Made Dashboard skip Bookings availability and Accounting snapshot subfetches/panels when the user lacks those modules. Classified the legacy `/api/reports/summary` compatibility route under the `audit-logs` backend capability so Reports stays focused on scheduled email reports while Audit Logs owns audit analytics. Added focused regression tests for frontend module route access and backend Reports/Audit Logs capability ownership.
Why it changed: The proposal work was complete, but the broader module run-through found that navigation and backend capabilities were stricter than direct frontend route access for custom restricted users. It also found a Reports/Audit Logs compatibility alias that needed capability ownership aligned with the current product split.
Files changed: apps/dev-erp/src/utils/moduleAccess.js, apps/dev-erp/src/utils/moduleAccess.test.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/backend/auth/accessConfig.js, apps/dev-erp/backend/auth/accessConfig.test.js, apps/dev-erp/README.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md.
Data impact: None. No schema, migration, seed, operational record, payment, rent, invoice, proposal, report config, report send, audit-log, or environment behavior changed.
Security impact: Positive. Frontend route access now better matches restricted module permissions, Dashboard avoids cross-module blocked calls for restricted users, and the Reports summary compatibility alias requires Audit Logs capability.
Testing done: Focused module access and backend capability tests passed. `pnpm --filter @faako/dev-erp run test` passed with 110 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `pnpm run monitoring:check` passed with 10 registered app workspaces and 12 monitored surfaces. `pnpm --filter @faako/config exec node --test src/monorepoApps/appRegistry.test.js` passed. `node --check apps/dev-erp/backend/server.js` passed. `git diff --check -- apps/dev-erp docs/apps/dev-erp packages/config scripts apps/bynana-portfolio` passed. `pnpm run project-registry:check` exited cleanly with the existing warning-only metadata coverage notes.
Rollback notes: Revert the module access route map/default redirect, Dashboard conditional subpanels, `/api/reports/summary` capability rule, tests, and documentation entry. No data rollback is required.
Next step: Smoke-test restricted-role navigation, Dashboard with and without Bookings/Accounting modules, Reports, Audit Logs, System Health, and Proposals on desktop and a narrow viewport after deployment.

### Proposal readiness, invoice handoff, and dashboard date filter

Date: 2026-06-03
Feature/change name: Proposal readiness, invoice handoff, and dashboard date filter
Apps affected: Dev ERP
What changed: Removed the Proposals experimental status, completed the proposal readiness flow with a Share proposal action, audit events for proposal create/update/share/client responses/invoice handoff, and an approved-proposal to editable invoice-draft backend handoff. The Proposals setup rail now shows invoice handoff state and can open Invoicing after a draft is linked. Invoice status validation now accepts quotation/accepted/declined states already used by the Invoicing UI. Dashboard daily brief now has a shared `DateField` that drives the displayed date, selected-day appointment cards, cached availability window, and weekly bookings fetch; the dashboard data hook also fetches/caches per selected range. Runtime TODO/FIXME comments were cleared from Dev ERP app/backend code.
Why it changed: Proposals was visually mature but still marked experimental and lacked the operational bridge from shared/client-approved proposals to finance. The dashboard brief date/range controls also looked interactive while part of the data path stayed fixed.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/hooks/useDashboardData.js, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/Dashboard/Dashboard.css, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/ProposalClientView.jsx, apps/dev-erp/src/pages/Proposals/proposalWorkflow.js, apps/dev-erp/src/pages/Proposals/proposalExportConfig.js, apps/dev-erp/src/pages/Proposals/proposalTemplates.js, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/pages/Rent/offlineRentPaymentQueue.js, apps/dev-erp/README.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md.
Data impact: No schema migration. Proposal records can now store invoice handoff metadata in existing JSON fields, and approved proposals can create new Invoice/InvoiceLineItem records through an authenticated admin action. Existing proposal drafts, share tokens, client responses, invoice send/quotation/payment behavior, rent, accounting, reports, and Paystack planning remain compatible.
Security impact: Proposal invoice creation remains authenticated/admin-only and organization-scoped. Public proposal links still use random expiring tokens and do not expose drafts, internal notes, staff metadata, editor controls, raw tokens, or invoice creation actions. Audit log writes add operational visibility without changing auth, CSRF, cookies, permissions, or payment-provider behavior.
Testing done: `node --check apps/dev-erp/backend/server.js`; runtime TODO/FIXME scan; `git diff --check -- apps/dev-erp docs/apps/dev-erp`; `pnpm --filter @faako/dev-erp run test` passed 104/104; `pnpm --filter @faako/dev-erp run lint` passed; `pnpm --filter @faako/dev-erp run build` passed.
Rollback notes: Revert the proposal share/invoice handoff route and UI actions, restore Proposals status metadata if needed, remove the dashboard date-field/range-hook changes, and revert the documentation updates. If invoice drafts were created from proposals, archive/delete those draft invoices manually according to finance policy before reverting behavior.
Next step: Smoke-test `/proposals`, `/proposal/view/:token`, `/invoicing`, and `/dashboard` in the deployed environment with one approved proposal and one selected future brief date.

### Stroane organization and surface-aware monitoring

Date: 2026-06-03
Feature/change name: Stroane organization and surface-aware monitoring
Apps affected: Dev ERP, shared config registry
What changed: Added Stroane as a default managed organization under Faako, added optional Stroane database health via `STROANE_DATABASE_URL`, expanded monitored frontend route coverage for Stroane, Faako, and REEBS public/portal surfaces, and moved Faako/Stroane API health into System Status instead of the website page grid. API and internal-only registry surfaces such as System Starter and UI Workbench are filtered out of website/portal page health.
Why it changed: Stroane was missing from Organizations and DB status, while the website health view was mixing hosted websites with backend/API and internal-only app surfaces.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/SystemHealth/SystemHealth.jsx, apps/dev-erp/src/app/navigation.js, apps/dev-erp/.env.example, apps/dev-erp/README.md, packages/config/src/monorepoApps/appRegistry.js, packages/config/src/monorepoApps/appRegistry.test.js, packages/config/README.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md.
Data impact: Startup seeding now ensures a `stroane` organization exists if missing and syncs it under Faako. No schema, migration, existing record mutation beyond default organization hierarchy sync, payment, invoice, rent, report, audit-log, or proposal persistence changes.
Security impact: No auth, CSRF, permission, cookie, CORS, or route-guard changes. Optional external DB/API checks only report health status when env values are configured.
Testing done: Focused registry/status tests passed. `pnpm run monitoring:check` passed with 10 registered app workspaces and 12 monitored surfaces. `pnpm --filter @faako/dev-erp run test` passed with 104 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `node --check apps/dev-erp/backend/server.js` and affected-file `git diff --check` passed.
Rollback notes: Remove the Stroane org seed/default hierarchy entry, optional Stroane DB pool/status, API/internal surface filtering, registry route expansions, and docs/test additions. No data rollback is required unless the newly seeded Stroane organization should be manually removed.
Next step: Deploy backend and frontend together, set `STROANE_DATABASE_URL` and Stroane/Faako API monitoring envs only where those health checks should be active, then smoke-test Organizations, Dashboard System Status, and System Health.

### Shared branded form control adoption

Date: 2026-06-02
Feature/change name: Shared branded form control adoption
Apps affected: Dev ERP, shared UI package
What changed: Replaced the remaining page-owned native selects and date-like inputs in Dev ERP with shared Faako `SelectField`, `DateField`, `MonthField`, and `TimeField` controls. Added reusable branded month and time variants to `@faako/ui`, removed obsolete Dev ERP native date-input compatibility CSS, and preserved the existing form state, validation, submit handlers, permissions, and API calls.
Why it changed: Several operational modules still exposed browser-native dropdown, calendar, month, and time widgets instead of the Faako shared visual language, creating inconsistent behavior and styling across browsers and smaller screens.
Files changed: packages/ui/src/components/Fields.tsx, packages/ui/src/ui.css, packages/ui/README.md, Dev ERP Accounting, Invoicing, Rent, Proposals, Productivity, Reports, Audit Logs, Dashboard, Public Booking, and User Control page files, apps/dev-erp/src/index.css, apps/dev-erp/src/pages/Productivity/Productivity.css, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md.
Data impact: None. No schema, migration, seed, operational record, payment, invoice, rent, proposal, report, or audit-log persistence changes.
Security impact: None. Existing auth, CSRF, permission, organization-scoping, and API boundaries remain unchanged.
Testing done: The Dev ERP raw-control sweep returned no page-owned `<select>` or `date`/`month`/`time` inputs under `apps/dev-erp/src`. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run test` passed with 104 tests. `pnpm --filter @faako/dev-erp run build` passed. `pnpm --filter @faako/ui-workbench run build` passed. `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit` passed. `git diff --check -- packages/ui apps/dev-erp docs/apps/dev-erp/progress-log.md docs/platform/platform-progress-log.md` passed.
Rollback notes: Restore the native page controls and Dev ERP compatibility CSS, then remove the shared month/time variants and this documentation entry. No data rollback is required.
Next step: Smoke-test the migrated selectors on desktop and a narrow viewport after deployment, especially rent payment month selection and public booking date/time selection.

### Document-first proposal generator

Date: 2026-06-02
Feature/change name: Document-first proposal generator
Apps affected: Dev ERP
What changed: Reworked `/proposals` into a complete document-first proposal builder. The left side is now the editable proposal document instead of a separate form beside a live preview. Added a modern setup rail for template selection, save/version actions, browser print/save-as-PDF export, secure-link preparation, secure-link copy, proposal metadata, theme controls, and the existing review workflow. Added removable pricing/timeline rows, a guarded New draft action, compact proposal loading skeletons, and a print-only clean preview renderer. Template switching now keeps edited compatible fields, manually chosen section visibility, saved-record identity, workflow state, and manually overridden theme values while adopting the new template's untouched defaults and section order.
Why it changed: Proposal creation needed to feel like editing the proposal itself. Switching templates also needed to preserve entered client and proposal content instead of forcing admins to retype shared fields.
Files changed: apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalTemplates.js, apps/dev-erp/src/pages/Proposals/proposalTemplates.test.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md.
Data impact: None. Existing proposal JSON content, proposal records, versions, secure tokens, client responses, invoices, payments, rent records, accounting entries, reports, and audit logs keep their existing persistence paths. Template changes remain local until the admin saves.
Security impact: Existing authenticated admin proposal APIs, organization scoping, CSRF behavior, expiring share tokens, client-safe payload stripping, and token-scoped client approval/request-changes rules remain unchanged.
Testing done: Added focused template-switch tests. `pnpm --filter @faako/dev-erp run test` passed with 104 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `git diff --check -- apps/dev-erp/src/pages/Proposals docs/apps/dev-erp apps/dev-erp/README.md` passed.
Rollback notes: Restore the previous split editor/live-preview JSX and CSS, remove `applyProposalTemplate` plus its tests, and revert the proposal documentation entries. No data rollback is required.
Next step: Smoke-test proposal editing, template switching, print/save-as-PDF, save/version increments, and secure shared-link approval on desktop and a narrow viewport after deployment.

### Shared themed skeleton loading adoption

Date: 2026-06-02
Feature/change name: Shared themed skeleton loading adoption
Apps affected: Dev ERP, shared UI package
What changed: Replaced Dev ERP session and module-fetch loading cards with the shared app-themed `AnimatedLoadingState` skeleton. Converted page imports to lazy route chunks behind a full-page skeleton boundary while preserving existing route guards, module access checks, public routes, and error boundaries.
Why it changed: Dev ERP used a separate spinner-card language for data fetches and plain session text during auth boot. Shared skeletons now give route transitions and operational fetches one consistent loading treatment.
Files changed: apps/dev-erp/src/App.jsx, apps/dev-erp/src/index.css, apps/dev-erp/src/components/JobsWidget/JobsWidget.jsx, Dev ERP page components with explicit fetch loading states, packages/ui/src/components/Feedback.tsx, packages/ui/src/ui.css, packages/ui/README.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md.
Data impact: None. No schema, migration, seed, operational record, payment, rent, invoice, proposal, report, or audit-log mutation changes.
Security impact: None. Existing auth boot, route guards, capability checks, organization scoping, cookies, CSRF handling, and API behavior remain unchanged.
Testing done: `pnpm --filter @faako/dev-erp run test` passed with 102 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `git diff --check` passed.
Rollback notes: Restore eager imports and the prior Dev ERP loading-card styles/usages, then revert the shared overlay option and this documentation entry. No data rollback is required.
Next step: Smoke-test auth boot and first navigation to Dashboard, Rent, Reports, and Audit Logs on desktop and a narrow viewport after deployment.

### Registry-complete monitoring and Insights workflow split

Date: 2026-06-02
Feature/change name: Registry-complete monitoring and Insights workflow split
Apps affected: Dev ERP, shared config registry
What changed: Reworked site monitoring to include every registered app workspace, preserve optional internal apps as `Not configured`, and fetch hosted pages through a bounded concurrent worker pool. Split Reports back to scheduled email configuration and manual-send workflows only. Moved audit analytics, incidents, hotspots, CSV export, and applied-filter loading into Audit Logs. Added standalone Insights navigation entries for Reports, System Health, and Audit Logs, plus responsive layout fixes for the newer monitoring and audit surfaces.
Why it changed: The monitoring dashboard silently omitted registered apps and checked sites in a sequential waterfall. Reports also mixed scheduled-report workflows with audit-log analytics, while smaller screens could overlap audit timeline content and badges.
Files changed: packages/config/src/monorepoApps/appRegistry.js, packages/config/README.md, apps/dev-erp/.env.example, apps/dev-erp/README.md, apps/dev-erp/backend/server.js, apps/dev-erp/backend/monitoring/siteStatus.js, apps/dev-erp/backend/monitoring/siteStatus.test.js, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/index.css, apps/dev-erp/src/utils/siteStatus.js, apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/SystemHealth/SystemHealth.jsx, apps/dev-erp/src/pages/Reports/Reports.jsx, apps/dev-erp/src/pages/Reports/Reports.css, apps/dev-erp/src/pages/AuditLogs/AuditLogs.jsx, apps/dev-erp/src/pages/AuditLogs/AuditLogs.css, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/module-consolidation-plan.md, docs/apps/dev-erp/pre-deploy-checklist.md, docs/apps/dev-erp/progress-log.md.
Data impact: None. No database schema, migration, seed, operational record, payment, rent, invoice, proposal, report configuration, or audit-log mutation changes.
Security impact: Existing authenticated admin and capability boundaries remain in place. The compatibility `/api/reports/summary` route remains available for older frontend deploys, while current audit analytics use `/api/audit-logs/summary`.
Testing done: `pnpm run monitoring:check` passed with 10 registered and 10 monitored app workspaces. `pnpm --filter @faako/dev-erp run test` passed with 102 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `node --check apps/dev-erp/backend/server.js`, `node --check apps/dev-erp/backend/monitoring/siteStatus.js`, and `git diff --check -- apps/dev-erp packages/config docs/apps/dev-erp` passed.
Rollback notes: Revert the registry, worker-pool helper, Reports/Audit Logs split, navigation metadata, responsive styles, and documentation entry. No data rollback is required.
Next step: Deploy backend and frontend together, configure optional internal hosted URLs only when available, and smoke-test Dashboard, System Health, Reports, and Audit Logs on desktop and a narrow viewport.

### Custom API DNS diagnosis and local proxy override

Date: 2026-06-02
Feature/change name: Dev ERP custom API DNS diagnosis and local proxy override
Apps affected: Dev ERP
What changed: Added untracked local `VITE_API_BASE=""`, `AUTH_COOKIE_SAME_SITE=lax`, and `AUTH_COOKIE_SECURE=false` overrides so Vite uses the local `/api` proxy and local HTTP can persist auth cookies, and clarified the hosted custom-domain deployment notes.
Why it changed: Live read-only checks confirmed `api.dev.nanaabaackah.com` currently resolves to the Cloudflare Pages frontend instead of the Railway backend. The Pages response returns SPA HTML for `/api/auth/session` and a wildcard-origin `405` for the login preflight. The Railway hostname itself returns the expected credential-aware CORS preflight. Local Vite also inherited the hosted API base and cookie flags from `.env`, bypassing its local proxy and preventing local HTTP session persistence.
Files changed: apps/dev-erp/.env.development (untracked local env), apps/dev-erp/.env.example, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/pre-deploy-checklist.md.
Data impact: None. No database, migration, operational record, payment, rent, invoice, proposal, or report changes.
Security impact: Positive. The fix preserves explicit credential-aware CORS and avoids widening the Railway origin allow-list for local development.
Testing done: Live read-only DNS lookup confirmed the custom API hostname CNAME points to the Cloudflare Pages project. Live preflight checks confirmed the custom hostname returns `405` with wildcard CORS, the Railway hostname accepts `https://dev.nanaabaackah.com`, and the Railway hostname rejects `http://localhost:5173`. The deployed frontend bundle contains `https://api.dev.nanaabaackah.com`.
Rollback notes: Remove the local override and documentation clarifications. No data rollback required.
Next step: Register `api.dev.nanaabaackah.com` as a Railway custom domain, replace its DNS CNAME with Railway's provided target, set Railway `AUTH_COOKIE_SAME_SITE=lax`, verify `/healthz` and auth preflight through the custom hostname, then smoke-test hosted and local login.

### Hosted login verification guard

Date: 2026-05-31
Feature/change name: Dev ERP hosted login verification guard
Apps affected: Dev ERP
What changed: Added a post-login `/api/auth/session` verification before the frontend stores the authenticated user or navigates into the dashboard. Updated the deployment runbook to state that the current Railway API hostname remains supported, while a same-site custom API hostname is required for reliable Safari persistence.
Why it changed: Live smoke tests confirmed that Railway health and CORS are healthy. The reported console sequence showed protected requests and `/api/auth/refresh` returning `401` immediately after login, which is consistent with Safari rejecting third-party cookies issued by `dev-production-9f73.up.railway.app` while the page is loaded from `dev.nanaabaackah.com`.
Files changed: apps/dev-erp/src/pages/Login/Login.jsx, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/pre-deploy-checklist.md.
Data impact: None. No schema, migration, operational record, payment, rent, invoice, proposal, or report data changes.
Security impact: Positive. The frontend no longer treats credential acceptance alone as proof that a browser session exists. Access tokens and refresh tokens remain HttpOnly cookies; no browser-readable bearer token or weakened cookie fallback was introduced.
Testing done: Live read-only checks confirmed Railway `/healthz` returns `200`, the login preflight permits `https://dev.nanaabaackah.com`, and unauthenticated `/api/auth/session` correctly returns `401`. `node --check apps/dev-erp/backend/server.js`; `node --check apps/dev-erp/backend/security/csrf.js`; `pnpm --filter @faako/dev-erp run test` passed with 99 tests; `pnpm --filter @faako/dev-erp run lint` passed; `pnpm --filter @faako/dev-erp run build` passed; `git diff --check -- apps/dev-erp docs/apps/dev-erp` passed.
Rollback notes: Revert the login session-verification request and this documentation entry. Doing so restores the previous immediate dashboard navigation, including the burst of unauthorized API calls when a browser rejects cookies.
Next step: For Safari reliability, map a Railway custom API domain such as `api.dev.nanaabaackah.com`, set Cloudflare Pages `VITE_API_BASE=https://api.dev.nanaabaackah.com`, retain Railway `CORS_ORIGINS=https://dev.nanaabaackah.com`, set Railway `AUTH_COOKIE_SAME_SITE=lax`, redeploy both services, and smoke-test login and browser reopen recovery.

### Hosted login persistence hardening

Date: 2026-05-31
Feature/change name: Dev ERP hosted login persistence hardening
Apps affected: Dev ERP
What changed: Audited the live Cloudflare-hosted frontend and Railway API login path. Added refresh-cookie recovery when the browser no longer has the previous CSRF token in `sessionStorage`, while leaving CSRF validation intact for unsafe business writes. Updated deployment guidance for the current direct Railway API hostname and documented a same-site custom API hostname as an optional browser-compatibility hardening step.
Why it changed: The live frontend bundle currently calls `https://dev-production-9f73.up.railway.app` directly. CORS is healthy, but the resulting API cookies are third-party relative to `https://dev.nanaabaackah.com` and can be blocked by Safari or privacy-restricted browsers. Reopened sessions could also fail refresh after the access cookie expired because the prior browser-tab CSRF token no longer existed.
Files changed: apps/dev-erp/backend/security/csrf.js, apps/dev-erp/backend/security/csrf.test.js, apps/dev-erp/.env.example, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/pre-deploy-checklist.md.
Data impact: None. No schema, migration, operational record, payment, rent, invoice, proposal, or report data changes.
Security impact: Unsafe business writes still require matching CSRF cookie/header tokens. `/api/auth/refresh` is recovery-only and continues to require the path-scoped HttpOnly refresh cookie, server-side token lookup, expiry/revocation checks, active user checks, organization scope checks, refresh rotation, and the configured CORS origin allow-list.
Testing done: Live read-only smoke tests confirmed `https://dev.nanaabaackah.com` is served by Cloudflare Pages, `/api/auth/session` on that host falls through to SPA HTML, the live frontend bundle calls `https://dev-production-9f73.up.railway.app` directly, Railway `/healthz` returns `200`, and Railway CORS preflight accepts `https://dev.nanaabaackah.com`. `node --check apps/dev-erp/backend/security/csrf.js`; `node --check apps/dev-erp/backend/server.js`; focused auth/CSRF tests passed with 32 tests; `pnpm --filter @faako/dev-erp run test` passed with 99 tests; `pnpm --filter @faako/dev-erp run lint` passed; `pnpm --filter @faako/dev-erp run build` passed; `git diff --check -- apps/dev-erp docs/apps/dev-erp` passed. `pnpm --filter @faako/dev-erp exec tsc --noEmit` could not run because this workspace does not install a `tsc` binary.
Rollback notes: Remove `/auth/refresh` from `CSRF_EXCLUDED_PATHS` and revert the same-site API deployment guidance. Reopened sessions may again require a fresh login after the access cookie expires.
Next step: Keep frontend `VITE_API_BASE=https://dev-production-9f73.up.railway.app`, set Railway `AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`, retain `CORS_ORIGINS=https://dev.nanaabaackah.com`, redeploy the API, and smoke-test login persistence. If browser third-party-cookie restrictions still interfere, optionally add a same-site Railway custom API hostname such as `api.dev.nanaabaackah.com`.

### Cross-site session stabilization and invoice paid-amount tracking

Date: 2026-05-31
Feature/change name: Dev ERP cross-site session stabilization and invoice paid-amount tracking
Apps affected: Dev ERP
What changed: Corrected hosted-session behavior for the separately deployed frontend and Railway API by defaulting production cookies to secure `SameSite=None`, returning CSRF tokens from login, session bootstrap, and refresh responses, retaining the token in frontend `sessionStorage`, and using it as the unsafe-request header fallback when the API-domain CSRF cookie cannot be read by the frontend origin. Added additive `Invoice.paidAmount` persistence, derived `balanceDue` and `unpaid`/`part_paid`/`paid`/`overpaid` display status, operator edit support, and matching internal preview, ledger, public invoice view, PDF, and invoice-email presentation.
Why it changed: Cross-site `SameSite=Lax` cookies were not attached to hosted API requests, causing successful login to collapse into immediate logout and module API failures. Invoice operators also needed partial-payment visibility without introducing a new payment ledger.
Files changed: apps/dev-erp/backend/auth/auth.controller.js, apps/dev-erp/backend/auth/auth.controller.test.js, apps/dev-erp/backend/invoices/paymentSummary.js, apps/dev-erp/backend/invoices/paymentSummary.test.js, apps/dev-erp/backend/invoiceEmailTemplate.js, apps/dev-erp/backend/server.js, apps/dev-erp/prisma/schema.prisma, apps/dev-erp/prisma/migrations/20260531000000_add_invoice_paid_amount/migration.sql, apps/dev-erp/src/api/client.ts, apps/dev-erp/src/utils/authSession.js, apps/dev-erp/src/utils/authSession.d.ts, apps/dev-erp/src/pages/Invoicing/Invoicing.jsx, apps/dev-erp/src/pages/InvoiceView/InvoiceView.jsx, apps/dev-erp/src/utils/invoicePdf.js, apps/dev-erp/.env.example, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/pre-deploy-checklist.md.
Data impact: Additive forward migration only. Existing invoices receive `paidAmount=0`, except existing `PAID` invoices are backfilled to their stored total so their derived balance remains zero. No rent payment, accounting entry, proposal, report, or operational record is removed.
Security impact: Positive. Production cross-site cookies remain `Secure`; CSRF validation is preserved through a backend cookie plus frontend header token; refresh now rechecks organization scope; and CORS remains origin allow-list driven. No browser-readable access token was introduced.
Testing done: Added auth controller coverage for cross-site CSRF token handoff and refresh rotation, plus pure invoice payment-summary tests. `node --check` passed for the server, auth controller, invoice summary helper, and invoice email template. `pnpm --filter @faako/dev-erp exec prisma validate` passed. `pnpm --filter @faako/dev-erp run test` passed with 98 tests. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `pnpm --filter @faako/finance run test` passed with 4 tests. Migration inspection found no destructive SQL.
Rollback notes: Revert the auth/session handoff and invoice tracking changes. If the invoice migration has deployed, preserve any entered `paidAmount` values before removing the column through a separately reviewed forward migration.
Next step: Configure Railway with `AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`, and the hosted frontend in `CORS_ORIGINS`; deploy the additive migration; then smoke-test login persistence and partial invoice edits against the hosted environment.

### Client proposal approval and request changes MVP

Date: 2026-05-19
Feature/change name: Client proposal approval and request changes MVP
Apps affected: Dev ERP
What changed: Added token-scoped client response endpoints for secure proposal links, plus client-view UI for Approve proposal and Request changes. Shared proposals can now be approved or receive a required revision message through `/proposal/view/:token`; the server updates status to `approved` or `changes_requested` and stores client name/contact/message/timestamps inside existing proposal content workflow JSON. The internal proposal workflow panel now shows client response state and requested-changes feedback.
Why it changed: Allow clients to respond to shared proposals online while keeping proposal review lightweight and avoiding invoice/payment workflow changes.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/src/pages/Proposals/ProposalClientView.jsx, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalWorkflow.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md
Data impact: Additive proposal-content JSON update only when a client responds. No database schema change, invoice/payment, Paystack, receipt, rent, accounting, report, or operational workflow behavior changed.
Security impact: Share token is validated, expired/unavailable tokens are rejected, actions are allowed only for `shared` proposals, internal notes/editor controls/staff metadata remain hidden from client pages, and the server remains source of truth. No digital signature, approval audit log, email notification, invoice conversion, or payment link is created.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`.
Rollback notes: Revert the public client response endpoints, client approval/request-changes UI, workflow display changes, and documentation updates. Existing proposal records may retain harmless `content.workflow.clientResponse` JSON from any test responses; no schema rollback required.
Next step: Proposal-to-invoice conversion planning, with server-owned approval/audit records and version locking before live finance integration.

### Online proposal share link and client view MVP

Date: 2026-05-18
Feature/change name: Online proposal share link and client view MVP
Apps affected: Dev ERP
What changed: Enabled the secure proposal client-view path for saved proposals that have a server-generated share token and are marked `shared` or `approved`. Added the public client-safe API route `/api/proposals/view/:token`, the client route `/proposal/view/:token`, a sanitized `ProposalClientView` that reuses the existing proposal preview, noindex/noarchive metadata, graceful invalid/expired/not-shared states, and a Download PDF button that uses the current print/save-as-PDF path. Updated the authenticated proposal editor copy so prepared links are described as active only after sharing/approval.
Why it changed: Let approved/shared proposals be viewed online through a non-guessable token while keeping drafts, internal notes, editor controls, invoice/payment flows, and Paystack work out of the client surface.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/pages/Proposals/ProposalClientView.jsx, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md
Data impact: None. Uses existing Proposal share-token fields only; no database schema, invoice/payment, approval, Paystack, receipt, rent, accounting, or operational data behavior changed.
Security impact: Client view is token-gated, limited to shared/approved non-archived proposals, rejects expired/unavailable/not-shared proposals, sets noindex/noarchive headers/meta, and strips workflow metadata, internal notes, staff/editor details, audit fields, proposal metadata, and the token from the client-safe payload. Server remains the source of truth.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`.
Rollback notes: Revert the public proposal API route, client route/component/styles, proposal editor copy, and documentation updates. Existing proposal records and share-token fields can remain; no data rollback required.
Next step: Proposal approval/request-changes flow and client-view expiry/view-tracking planning.

### Proposal template expansion and blank proposal flow

Date: 2026-05-18
Feature/change name: Proposal template expansion and blank proposal flow
Apps affected: Dev ERP
What changed: Added a first-class Start from Scratch / Blank Proposal option and expanded the proposal template library with ERP system, business website, client portal, inventory/POS, operational workflow, business automation, onboarding/implementation, service, maintenance/support, and future travel itinerary starters. The gallery now searches template tags, shows lightweight Preview and Use/Start actions, displays the visible/total template count, and includes a clear empty-state reset action.
Why it changed: Give Dev ERP admins more flexible proposal creation paths while keeping the existing proposal schema, preview, persistence, approval foundation, and future export/payment boundaries intact.
Files changed: apps/dev-erp/src/pages/Proposals/proposalTemplates.js, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/ProposalPreview.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: None. Template defaults and local draft creation only; no database schema, proposal persistence contract, invoice/payment, Paystack, approval, PDF, AI, or live workflow behavior changed.
Security impact: Private authenticated proposal UI only. No public proposal links, client approval routes, payment links, AI generation, auth behavior, or permission behavior changed.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`.
Rollback notes: Revert the expanded template list, gallery action/empty-state changes, CSS adjustments, and documentation updates. No data rollback required.
Next step: Manual proposal-to-invoice draft generation planning.

### Auth session refresh retry

Date: 2026-05-18
Feature/change name: Auth session refresh retry
Apps affected: Dev ERP
What changed: Updated the shared Dev ERP frontend API client so authenticated API calls that receive a `401` attempt the existing `/api/auth/refresh` endpoint once, then retry the original request with freshly computed credentials and CSRF headers. If refresh fails, the app keeps the existing local sign-out behavior.
Why it changed: Prevent active users from being signed out after the 15-minute access token expires when a valid refresh cookie is still available.
Files changed: apps/dev-erp/src/api/client.ts, apps/dev-erp/README.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/progress-log.md
Data impact: None. No database schema, migrations, payment/rent/invoice/proposal data, or operational records changed.
Security impact: Uses the existing server-side refresh-token flow and still relies on backend validation, CSRF checks, cookie scoping, token rotation, and organization/capability enforcement. No auth bypass or permission behavior change.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`.
Rollback notes: Revert the API client refresh retry and documentation updates to restore immediate sign-out on expired access token `401` responses.
Next step: Monitor session behavior during normal Dev ERP use and consider documenting configurable token lifetimes if needed.

### Proposal UX polish pass

Date: 2026-05-18
Feature/change name: Proposal UX polish pass
Apps affected: Dev ERP
What changed: Simplified Proposal Template Gallery cards into a thumbnail-first layout with minimal labels and lightweight Preview/Use template actions, reduced busy metadata on template cards, softened hover/focus behavior, and refined the live preview surface so proposal content reads more like a document than a dashboard panel.
Why it changed: Improve proposal scanability, readability, and mobile usability before PDF, invoice, Paystack, approval, or AI phases.
Files changed: apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: None. UI-only refinement; no database schema, proposal persistence, approval, invoice/payment, Paystack, auth, or workflow behavior changed.
Security impact: Presentation-only. Existing authenticated proposal boundaries, organization scoping, secure-link preparation limits, and disabled public/client workflows remain unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; proposal UI hardcoded color scan.
Rollback notes: Revert the proposal gallery JSX/CSS polish and documentation updates. No data rollback required.
Next step: Manual proposal-to-invoice draft generation.

### Error page visual redesign

Date: 2026-05-18
Feature/change name: Error page visual redesign
Apps affected: Dev ERP
What changed: Redesigned the Dev ERP error page section to closely follow the referenced EasySeller direction: full-screen section, centered barcode-style mark, spaced `ERROR` label, oversized serif page-not-found title, right accent rail, primary pill recovery CTA, and a quieter back action. The section now supports Dev ERP light and dark themes through theme variables while keeping the composition intact.
Why it changed: Match the requested reference section more closely while preserving existing routing and recovery behavior.
Files changed: apps/dev-erp/src/pages/ErrorPage/ErrorPage.jsx, apps/dev-erp/src/index.css, docs/apps/dev-erp/progress-log.md
Data impact: None. UI-only change; no database schema, API behavior, proposal logic, auth, invoice/payment, rent, or operational data changed.
Security impact: Presentation-only. Existing routing, session checks for dashboard/login recovery, and error behavior remain unchanged.
Testing done: Pending verification: Dev ERP lint and Dev ERP build.
Rollback notes: Revert the ErrorPage JSX section structure, error-page CSS changes, and this documentation entry.
Next step: Visual QA of public `/error` and wildcard 404 routes on desktop and mobile.

### Proposal Generator UI simplification

Date: 2026-05-18
Feature/change name: Proposal Generator UI simplification
Apps affected: Dev ERP
What changed: Redesigned the Dev ERP proposal page into a simpler template-focused experience with a clean hero, search field, category filter chips, visual template gallery, compact recent proposal list, clearer Preview/Use template/Edit actions, and a calmer two-column editor/live-preview layout. Fixed proposal template and recent proposal cards to apply `bubble-card` where intended while keeping the document preview styled as a proposal surface instead of a dashboard panel.
Why it changed: Improve scanability and usability of the Proposal Generator before future proposal-to-invoice, PDF, Paystack, approval, or AI work.
Files changed: apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalTemplates.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: None. UI-only redesign; no database schema, proposal persistence API behavior, approval logic, invoice/payment logic, Paystack behavior, or public proposal access changed.
Security impact: Presentation-only. Existing authenticated proposal access, organization scoping, secure-token preparation boundaries, and disabled public/client workflows remain unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; affected-file `git diff --check`; proposal UI hardcoded color scan.
Rollback notes: Revert the proposal page JSX/CSS/template category metadata and documentation updates. No data rollback required.
Next step: Manual proposal-to-invoice draft generation.

### Proposal template management foundation

Date: 2026-05-18
Feature/change name: Proposal template management foundation
Apps affected: Dev ERP
What changed: Added a dedicated proposal template management foundation in `proposalTemplates.js` with template keys, names, descriptions, proposal types, default section ordering, enabled/disabled section metadata, style references, and reusable default content placeholders for ERP, website, onboarding, and future travel proposal templates. Updated the proposal editor to load drafts from the new template layer, show template/style/section metadata, and retain template metadata on local drafts.
Why it changed: Make proposal layouts and structures configurable and scalable without hardcoding one proposal type before PDF generation, AI wording, invoice conversion, Paystack links, or public proposal editing are introduced.
Files changed: apps/dev-erp/src/pages/Proposals/proposalSchema.js, apps/dev-erp/src/pages/Proposals/proposalTemplates.js, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: None. Template defaults affect local proposal draft creation only and do not change database schema, saved proposal API behavior, invoice/payment/rent/accounting/report data, PDF generation, or public proposal access.
Security impact: Private authenticated proposal editor foundation only. No broad public editing, PDF export, AI generation, invoice conversion, Paystack payment links, approval routes, auth behavior, or permission behavior changed.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/dev-erp run test`; affected-file `git diff --check`.
Rollback notes: Revert the new template helper file and restore proposal starter creation to `proposalSchema.js`; remove the template metadata UI and documentation updates. Existing saved proposals can ignore draft template metadata.
Next step: Manual proposal-to-invoice draft generation.

### Proposal approval flow foundation

Date: 2026-05-18
Feature/change name: Proposal approval flow foundation
Apps affected: Dev ERP
What changed: Added `changes_requested` to proposal workflow statuses, added an internal review workflow panel, review notes, internal comments, change-request notes, approval-readiness checks, workflow status badges/descriptions, disabled future client action placeholders, and server-owned status history metadata stored inside the proposal content. Proposal status changes continue through the authenticated admin proposal save flow.
Why it changed: Prepare Dev ERP proposals for controlled internal review, future client review, approval, revision-request, onboarding, invoice-conversion, and travel proposal workflows without exposing public approval actions yet.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalSchema.js, apps/dev-erp/src/pages/Proposals/proposalWorkflow.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: Additive proposal-content workflow metadata only. No database schema changes, invoice generation, Paystack links, payment behavior, rent/accounting/report behavior, or public proposal access changes.
Security impact: Internal authenticated workflow-state foundation only. Organization scoping remains enforced through existing proposal APIs. Client approval, public revision requests, digital signatures, invoice conversion, Paystack payment workflows, notifications, and analytics remain disabled.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; affected-file `git diff --check`.
Rollback notes: Revert the workflow status/helper/UI/server normalization additions and documentation updates. Existing proposal records can ignore the extra workflow metadata; no schema rollback required.
Next step: Proposal-to-invoice conversion planning.

### Proposal PDF/export architecture foundation

Date: 2026-05-18
Feature/change name: Proposal PDF/export architecture foundation
Apps affected: Dev ERP
What changed: Split the proposal preview into an export-aware `ProposalPreview.jsx` component, added `proposalExportConfig.js` for export targets, section roles, page modes, print-break hints, and section metadata, added `data-export-*` hooks to preview sections, and strengthened print styles for A4 layout, app chrome hiding, cover/page behavior, section break avoidance, and color preservation. The online proposal preview remains the source of truth for future PDF export. No PDF download or server renderer was added.
Why it changed: Prepare Dev ERP proposals for future presentation-style PDF export while keeping the current online preview, private persistence, and secure-link foundation stable.
Files changed: apps/dev-erp/src/pages/Proposals/ProposalPreview.jsx, apps/dev-erp/src/pages/Proposals/proposalExportConfig.js, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/platform/platform-progress-log.md
Data impact: None. No database schema, proposal persistence contract, invoice, payment, receipt, rent, booking, accounting, report, Paystack, or operational data changed.
Security impact: Export planning and print-safe presentation only. No public proposal links, PDF files, file storage, payment links, approval flows, invoice conversion, or AI generation were implemented.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `git diff --check`.
Rollback notes: Revert the new preview/export helper files, restore inline preview rendering in `Proposals.jsx`, revert the print-style additions, and revert documentation updates. No data rollback required.
Next step: Proposal approval flow foundation.

### Proposal persistence and secure share-link foundation

Date: 2026-05-18
Feature/change name: Proposal persistence and secure share-link foundation
Apps affected: Dev ERP
What changed: Added an additive Proposal persistence model and migration, authenticated admin-only proposal API routes, private saved proposal list, save/update behavior, lightweight version increments, internal preview route `/proposals/:proposalId/preview`, proposal status management, creator/last-editor metadata, and secure share-token preparation for future client viewing. The share-token endpoint stores a random server-generated token with expiry metadata but does not expose public proposal content.
Why it changed: Allow Dev ERP proposals to be safely saved, managed, versioned, and prepared for secure online sharing before PDF export, approval flows, invoice conversion, Paystack integration, or AI proposal generation.
Files changed: apps/dev-erp/prisma/schema.prisma, apps/dev-erp/prisma/migrations/20260518000000_add_proposal_foundation/migration.sql, apps/dev-erp/backend/server.js, apps/dev-erp/backend/auth/accessConfig.js, apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalSchema.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/app/navigation.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/system-status.md, docs/platform/platform-progress-log.md
Data impact: Additive proposal table and private proposal records only. No invoice, payment, receipt, rent, booking, accounting, report, Paystack, or existing operational workflow data is changed.
Security impact: Proposal APIs require authenticated admin access and organization scoping. Share tokens are random and server-generated with expiry metadata. Public proposal content routes, approvals, invoice conversion, payment links, PDFs, and AI generation remain disabled.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/dev-erp exec prisma validate`; `git diff --check`.
Rollback notes: Revert the proposal schema/migration/API/frontend/docs changes. If the migration has been applied, archive/export saved proposal drafts before dropping the `Proposal` table.
Next step: Proposal PDF/export architecture.

### Proposal template schema and preview foundation

Date: 2026-05-18
Feature/change name: Proposal template schema and preview foundation
Apps affected: Dev ERP
What changed: Added an experimental `/proposals` frontend-only module with a template list, proposal editor shell, reusable proposal block schema, editable personal-note fields, section ordering controls, theme-aware responsive preview, and print-aware preview CSS. Added proposal type support for ERP, website, onboarding, and future travel proposals. Registered the module in Dev ERP navigation metadata without adding persistence, public links, approval, invoice conversion, Paystack links, PDFs, or AI generation.
Why it changed: Establish the reusable proposal structure and preview foundation before implementing persistence, secure online viewing, PDF generation, approval, invoice conversion, Paystack payment links, or AI-assisted wording.
Files changed: apps/dev-erp/src/pages/Proposals/Proposals.jsx, apps/dev-erp/src/pages/Proposals/Proposals.css, apps/dev-erp/src/pages/Proposals/proposalSchema.js, apps/dev-erp/src/App.jsx, apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/utils/moduleAccess.js, apps/dev-erp/README.md, docs/apps/dev-erp/proposal-module-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/system-status.md, docs/platform/platform-progress-log.md
Data impact: None. Proposal edits are in-memory frontend state only; no database schema, API, invoice, payment, receipt, accounting, report, rent, or public-token data changed.
Security impact: Low-risk preview foundation. No public proposal links, approval flow, payment links, AI generation, persistence, auth changes, or permission logic changes were implemented.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; affected source review; `git diff --check`.
Rollback notes: Remove `/proposals` route, proposal page/schema/styles, registry/navigation/module-access entry, and documentation updates. No data rollback required.
Next step: Proposal persistence and secure share-link planning.

### Dev ERP monitoring and Paystack foundation

Date: 2026-05-18
Feature/change name: Dev ERP monitoring and Paystack foundation
Apps affected: Dev ERP
What changed: Added a root `pnpm run monitoring:check` script that scans `apps/`, compares app directories against the shared monorepo app registry, verifies monitoring-enabled apps resolve into monitoring output, and prints only app keys/counts. Added a non-runtime Paystack config descriptor for expected Dev ERP server-side Paystack environment keys and safe configuration-status reporting without secret values. Added Paystack placeholders to `.env.example` and created `docs/apps/dev-erp/paystack-foundation-plan.md` for invoice/payment integration planning.
Why it changed: Keep Dev ERP monitoring aligned as apps are added and prepare Paystack invoice/payment work safely before Proposal Generator work.
Files changed: scripts/check-monorepo-app-registry.mjs, package.json, apps/dev-erp/backend/payments/paystack.config.js, apps/dev-erp/.env.example, apps/dev-erp/README.md, README.md, packages/config/README.md, docs/apps/dev-erp/paystack-foundation-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/system-status.md, docs/platform/platform-progress-log.md
Data impact: None. No database schema changes, migrations, invoice/payment/rent persistence changes, receipt records, or report data changes.
Security impact: Improves monitoring drift detection and Paystack safety planning. No secrets are printed by the registry check. Paystack keys are documented as server-side env values only; no payment links, webhooks, settlement verification, receipt generation, or payment status changes were implemented.
Testing done: `pnpm run monitoring:check` passed. `node --input-type=module -e "import('./apps/dev-erp/backend/payments/paystack.config.js').then(...)"` passed. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp run build` passed. `git diff --check` passed.
Rollback notes: Remove the registry check script and root script entry, remove the non-runtime Paystack config descriptor and `.env.example` placeholders, and revert documentation updates. No data rollback required.
Next step: Proposal Generator foundation.

### Production verification and monitoring stabilization

Date: 2026-05-17
Feature/change name: Production verification and monitoring stabilization
Apps affected: Dev ERP
What changed: Dev ERP monitoring now reads monitored app metadata from `@faako/config` instead of a local hardcoded `SITE_PAGES` array. The monitoring list covers REEBS Portal, Dev ERP, Stroane Web, Faako Website, Faako API, REEBS Website, the portfolio site, and Faako ERP while preserving existing legacy dashboard ids for `nana`, `reebs`, and `faako`. Shared app-mode helpers and generic maintenance/read-only/degraded UI wrappers were added at the platform level for future opt-in use, but Dev ERP runtime maintenance behavior was not wired or enforced in this phase. Dev ERP lint, type check, and production build were re-run during the stabilization sprint.
Why it changed: Keep Dev ERP monitoring aligned with the current monorepo app set without fragile local duplication, and verify the fully live system before more feature work.
Files changed: apps/dev-erp/backend/server.js, apps/dev-erp/README.md, packages/config/src/appModes/appModes.js, packages/config/src/monorepoApps/appRegistry.js, packages/config/src/index.js, packages/config/src/index.ts, packages/config/README.md, packages/ui/src/components/ERPNotifications.tsx, packages/ui/src/ui.css, packages/ui/README.md, docs/platform/codex-handoff-verification.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Read-only monitoring metadata plus presentation/config-only maintenance foundations. No auth, permissions, operational records, rent/payment records, reports, email workflows, AI/productivity endpoints, or schema behavior changed.
Testing done: Dev ERP config import check returned 8 monitored entries. `pnpm --filter @faako/dev-erp run lint` passed. `pnpm --filter @faako/dev-erp exec tsc --noEmit` passed. `pnpm --filter @faako/dev-erp run build` passed.
Rollback notes: Revert Dev ERP `backend/server.js` to the previous local `SITE_PAGES` array and remove the shared app registry export. No data rollback required.
Next step: Route-level visual QA for System Health, Dashboard site monitoring, Settings Sync Review, and activity feed.

### Theme and styling consistency fix

Date: 2026-05-13
Feature/change name: Theme and styling consistency fix
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now wraps `<SyncReviewPanel>` and `<ERPActivityFeed>` in a single `<StackGroup>` from `@faako/ui` instead of using two inline `style={{ marginTop: "1rem" }}` overrides. The existing Dev ERP `.stack { display: grid; gap: 1rem }` rule and the outer `.page { gap: 1.2rem }` rule together provide the same vertical rhythm without inline styles, satisfying the "remove inline styles where they duplicate theme concerns" rule. Dev ERP visual appearance is unchanged. The shared `ERPActivityFeed` component was also fixed at the package level: `.ui-erp-activity-detail` is now tone-aware (default muted; red only when the item's tone is `error`; warning when `warning`) instead of always rendering detail text in danger color; and the component now accepts optional `className`/`style` props so Dev ERP and any future consumer can apply app-specific theming or spacing without forking. No Dev ERP business logic, auth, alert settings, rent/payment records, invoices, reports, email workflows, offline sync behavior, or database schema changed.
Why it changed: Align newly-added components with Dev ERP's existing theme conventions and remove inline-style duplication.
Files changed: packages/ui/src/components/ERPActivityFeed.tsx, packages/ui/src/ui.css, apps/dev-erp/src/pages/Settings/Settings.jsx, packages/ui/README.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md
Data impact: None.
Security impact: UI-only styling consistency. No auth, permissions, API behavior, rent/payment records, invoices, reports, email workflows, AI/productivity endpoints, offline queue processing, database schema, or data access behavior changed.
Testing done: `pnpm --filter @faako/dev-erp run lint` — clean. `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit` — clean.
Rollback notes: Restore the two inline `marginTop: "1rem"` styles and remove the `<StackGroup>` wrapper if any visual regression appears.
Next step: Continue module enable/disable persistence planning; consider migrating `@faako/offline-sync` `SyncReviewPanel` inline JS styles to shared CSS classes after separate manual review.

### Organization settings and tenant foundation

Date: 2026-05-13
Feature/change name: Organization settings and tenant foundation
Apps affected: Dev ERP (shared platform foundation only — no Dev ERP app code changed)
What changed: The new shared `@faako/org-settings` package is available. It provides `normalizeOrganizationSettings`, `getOrganizationDisplayName`, `getOrganizationCurrency`, `getOrganizationCurrencySymbol`, `getOrganizationTimezone`, `getOrganizationBranding`, `getOrganizationContactInfo`, `stripSensitiveOrgSettings`, currency constants (GHS default), timezone constants (Africa/Accra default), and `ORG_SETTINGS_FIELDS`. No Dev ERP app code, backend routes, auth behavior, alert settings, rent/payment records, invoices, reports, email workflows, offline queue behavior, or database schema changed. Future Dev ERP adoption starting points: display businessName/currency/timezone in a new org section of the Settings page after a safe /api/org/settings endpoint exists; use getOrganizationCurrencySymbol in Rent/Invoicing display helpers after currency is persisted per org.
Why it changed: Establish a shared org configuration foundation for future per-org branding and settings display without touching live workflows.
Files changed: packages/org-settings/* (new), packages/notifications/src/index.js, packages/finance/src/index.js, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, docs/apps/dev-erp/progress-log.md, docs/apps/reebs-portal/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: Additive foundation only. No data changes.
Security impact: Foundation only. stripSensitiveOrgSettings blocks credentials from leaking. No app behavior changed.
Testing done: 44/44 tests pass in @faako/org-settings. `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`.
Rollback notes: Remove packages/org-settings and revert TODO updates. No data rollback required.
Next step: Design /api/org/settings read endpoint (scoped by authenticated session organizationId); add org display section to Dev ERP Settings after endpoint is available.

### Admin operational activity feed

Date: 2026-05-13
Feature/change name: Admin operational activity feed
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now renders `ERPActivityFeed` from `@faako/ui` below the `SyncReviewPanel`. The feed shows up to 5 recent offline sync queue events derived from the existing `useSyncQueueSummary` data already loaded on the page. No new API calls are made. Items display: action label (`getQueueActionLabel`), queue status formatted as a human-readable badge, tone mapped from queue status (SYNCED→success, FAILED/NEEDS_REVIEW→error, CONFLICT→warning, CANCELLED/RESOLVED→neutral, others→info), first 120 characters of last error if present, and item timestamp. Customer data, payment details, tokens, and secrets are not surfaced. The feed is hidden when there are no items and the queue is not loading. Existing Sync Review Panel behavior, alert preference state, save/test handlers, API calls, auth/session handling, SMS availability checks, and offline sync logic are unchanged.
Why it changed: Give Dev ERP admins a quick glance at recent sync activity without leaving the Settings page, using data already loaded locally. Proves the shared ERPActivityFeed component in a low-risk settings surface before considering dashboard or workflow-heavy surfaces.
Files changed: packages/ui/src/components/ERPActivityFeed.tsx, packages/ui/src/index.ts, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/Settings/Settings.jsx, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: Presentational only. Reads existing IndexedDB queue data already loaded by `useSyncQueueSummary`. No new reads, writes, or API calls.
Security impact: No tokens, secrets, passwords, payment details, customer data, or stack traces surfaced. Error strings capped at 120 characters. Queue status and action labels only.
Testing done: `pnpm --filter @faako/dev-erp run lint` — clean. `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`.
Rollback notes: Remove the `syncActivityItems` useMemo and `<ERPActivityFeed>` render block from Settings.jsx. Remove the `ERPActivityFeed` import from the @faako/ui import. No data rollback required.
Next step: Dev ERP Dashboard activity feed adoption (pending manual review of existing timeline).

### Audit logging and operational visibility foundation

Date: 2026-05-13
Feature/change name: Audit logging and operational visibility foundation
Apps affected: Dev ERP (shared platform foundation only — no Dev ERP app code changed)
What changed: The new shared `@faako/audit` package is available. It provides audit event constants, safe actor/org reference helpers, sensitive metadata stripping, event normalization (createAuditEvent, createSyncAuditEvent, createSettingsAuditEvent), and display formatting helpers. No Dev ERP app code, backend routes, auth behavior, rent/payment records, invoices, reports, email workflows, offline queue behavior, or database schema changed. Future Dev ERP audit adoption starting points: createSyncAuditEvent for rent payment queue sync outcomes, createSettingsAuditEvent for settings saves, and AUDIT_ACTION_TYPES for future server-side audit log writes.
Why it changed: Establish a shared audit foundation for future operational visibility without touching live workflows.
Files changed: packages/audit/* (new), packages/offline-sync/src/index.js, packages/finance/src/index.js, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/reebs-portal/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: Additive foundation only. No data changes.
Security impact: Foundation only. No automated logging or transmission. Sensitive metadata is stripped by design.
Testing done: 26/26 tests pass in @faako/audit. `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`.
Rollback notes: Remove packages/audit and revert TODO updates. No data rollback required.
Next step: Admin operational activity feed.

### Mobile-first responsive polish wave

Date: 2026-05-12
Feature/change name: Mobile-first responsive polish wave
Apps affected: Dev ERP (shared shell and shared UI packages only)
What changed: CSS-only improvements to the shared ERP shell and shared UI components used by Dev ERP. No Dev ERP app code, backend routes, auth, operational records, rent/payment records, invoices, reports, email workflows, or database behavior changed. Shared improvements: `dvh` viewport height with `vh` fallbacks on shell frame and sidebar panel; bottom nav safe-area positioning for notched phones; bottom nav button touch targets (min-height 2.75rem) and `touch-action: manipulation`; bottom nav keyboard focus-visible outline; sidebar nav `overscroll-behavior: contain`; modal/drawer `dvh` max-height with `vh` fallbacks; dialog body `overscroll-behavior: contain`; dialog close button touch target; and `ui-erp-field__control font-size: 1rem` for iOS auto-zoom prevention.
Why it changed: Polish mobile usability and viewport accuracy for the shared shell and UI layer used by Dev ERP without changing any app, workflow, or backend behavior.
Files changed: packages/theme/src/erp-shell.css, packages/ui/src/ui.css, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/reebs-portal/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: CSS-only changes. No auth, permissions, API behavior, workflow logic, database schema, or data access behavior changed.
Testing done: `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; visual review of changed CSS selectors; `git diff --check`.
Rollback notes: Revert erp-shell.css and ui.css. No data rollback required.
Next step: Audit logging and operational visibility foundation.

### Shared in-app notification and alert UI

Date: 2026-05-12
Feature/change name: Shared in-app notification and alert UI
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now uses `ERPNotice` from `@faako/ui` for two static informational notices: the SMS availability notice (tone "info") and the storage mode notice (tone "success" or "warning" based on storageMode). The dynamic save/load status notice (`status.message`) was left unchanged because it can carry auth-related error text and is marked pending manual review. All other Settings behavior — alert preferences state, save/test handlers, API calls, auth/session handling, SMS availability checks, and Sync Review — is unchanged.
Why it changed: Prove the shared ERP notice foundation in a low-risk static settings surface before considering workflow-heavy or auth-adjacent notice areas.
Files changed: packages/ui/src/components/ERPNotifications.tsx, packages/ui/src/index.ts, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/Settings/Settings.jsx, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: Presentation-only shared UI. Auth, permissions, alert preferences API behavior, save/test handlers, SMS availability, Sync Review, rent/payment records, invoices, reports, email workflows, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; `git diff --check` on changed files; trailing-whitespace scan.
Rollback notes: Revert the Dev ERP Settings ERPNotice adoption to restore the previous inline `.notice` div markup. No data rollback is required.
Next step: Mobile-first responsive polish wave.

### Shared modal and action foundation

Date: 2026-05-12
Feature/change name: Shared modal and action foundation
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now uses the shared `ERPActionBar`, `ERPPrimaryAction`, and `ERPSecondaryAction` presentation wrappers for alert preference action buttons. The page still owns alert preference state, save/test handlers, loading flags, API calls, auth/session handling, SMS availability checks, and local Sync Review behavior.
Why it changed: Prove the shared ERP action foundation in a low-risk settings surface before considering workflow-heavy modals or actions such as invoices, rent payments, user access changes, appointment settings, reports, or AI/productivity actions.
Files changed: packages/ui/src/components/ERPActions.tsx, packages/ui/src/components/ERPModal.tsx, packages/ui/src/components/Primitives.tsx, packages/ui/src/index.ts, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/Settings/Settings.jsx, apps/dev-erp/README.md, apps/reebs-portal/README.md, README.md, docs/platform/platform-status.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: Presentation-only shared UI. Auth, permissions, alert preferences API behavior, rent/payment records, invoices, reports, email workflows, AI/productivity endpoints, offline queue processing, database schema, modal state ownership, save/delete/submit behavior, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; `git diff --check` on the changed shared UI, Dev ERP Settings, README, and documentation files; trailing-whitespace scan on the same files.
Rollback notes: Revert the Dev ERP Settings action wrapper adoption and shared modal/action component additions. No data rollback is required.
Next step: Shared notification/in-app alert UI.

### Shared ERP form foundation

Date: 2026-05-12
Feature/change name: Shared ERP form foundation
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now uses the shared `ERPFieldGroup` presentation wrapper for alert subscription fields. Action button wrappers are covered by the later modal/action foundation entry. The page still owns alert preference state, save/test handlers, API calls, auth/session handling, SMS availability checks, and local Sync Review behavior.
Why it changed: Prove the shared ERP form foundation in a low-risk settings surface before considering workflow-heavy forms such as rent payments, invoices, user access changes, appointment settings, reports, or AI/productivity actions.
Files changed: packages/ui/src/components/ERPForm.tsx, packages/ui/src/components/Primitives.tsx, packages/ui/src/index.ts, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/Settings/Settings.jsx, apps/dev-erp/README.md, apps/reebs-portal/README.md, README.md, docs/platform/platform-status.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: Presentation-only shared UI. Auth, permissions, alert preferences API behavior, rent/payment records, invoices, reports, email workflows, AI/productivity endpoints, offline queue processing, database schema, validation rules, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; `git diff --check` on the changed shared UI, Dev ERP Settings, README, and documentation files; trailing-whitespace scan on the same files.
Rollback notes: Revert the Dev ERP Settings `ERPFieldGroup` adoption and shared form component additions. No data rollback is required.
Next step: Shared modal/action foundation.

### Shared ERP table foundation

Date: 2026-05-12
Feature/change name: Shared ERP table foundation
Apps affected: Dev ERP System Health
What changed: Dev ERP System Health now uses the shared `ERPTable` and `ERPStatusBadge` presentation components for the read-only service status table. The page still owns health data loading, refresh behavior, incident notes, status mapping, and all API behavior.
Why it changed: Prove the shared ERP table foundation in a low-risk display-heavy area before considering workflow-heavy tables such as Rent, Invoicing, Reports, User Control, or payment-adjacent views.
Files changed: packages/ui/src/components/ERPTable.tsx, packages/ui/src/index.ts, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/SystemHealth/SystemHealth.jsx, apps/dev-erp/README.md, README.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: Presentation-only shared UI. Auth, permissions, system health API behavior, incident note local storage behavior, reports, rent/payment records, invoices, email workflows, AI/productivity endpoints, database schema, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; `git diff --check` on the changed shared UI, Dev ERP System Health, README, and documentation files; trailing-whitespace scan on the same files.
Rollback notes: Revert the System Health `ERPTable`/`ERPStatusBadge` adoption and shared table component additions. No data rollback is required.
Next step: Shared form foundation implementation.

### Shared UI system cleanup and extraction

Date: 2026-05-12
Feature/change name: Shared UI system cleanup and extraction
Apps affected: Dev ERP Settings
What changed: Dev ERP Settings now uses low-risk shared ERP panel, panel-header, stack, and form-group wrappers from `@faako/ui` for the alert settings presentation. The wrappers preserve existing `panel-grid`, `panel`, `panel-header`, `stack`, and `form-field` class names, so the rendered CSS hooks stay equivalent.
Why it changed: Reduce repeated presentation markup and prepare for a shared UI system while preserving Dev ERP's live alert settings, Sync Review behavior, routes, auth, API calls, and storage behavior.
Files changed: packages/ui/src/components/Primitives.tsx, packages/ui/src/components/Fields.tsx, packages/ui/src/ErpPageHeader.tsx, packages/ui/src/ErpShellFrame.tsx, packages/ui/src/ErpShellTopbar.tsx, packages/ui/src/ui.css, packages/ui/README.md, apps/dev-erp/src/pages/Settings/Settings.jsx, apps/dev-erp/README.md, README.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/reebs-portal/progress-log.md, docs/apps/reebs-portal/implementation-notes.md
Data impact: None.
Security impact: Presentation-only cleanup. Auth, permissions, alert preferences, offline queue review, rent/payment records, operational records, reports, email workflows, AI/productivity endpoints, APIs, database schema, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`; `pnpm --filter @faako/dev-erp run build`; `pnpm --filter @faako/stroane-web exec tsc -p tsconfig.app.json --noEmit`; `git diff --check` on the changed shared UI, Dev ERP Settings, README, and documentation files.
Rollback notes: Revert the Dev ERP Settings wrapper imports/usages and shared UI wrapper additions. No data rollback is required.
Next step: Shared form/table system planning.

### Safe Cleanup Wave 1

Date: 2026-05-12
Feature/change name: Safe Cleanup Wave 1
Apps affected: Dev ERP
What changed: Removed an unused activity-log catch binding in Dashboard and stabilized the Settings Sync Review refresh callback reference used by retry/cancel/resolve controls. No rent, accounting, invoice, auth, report, booking, public route, or backend behavior changed.
Why it changed: Clear the low-risk Dev ERP lint issue found during the cleanup audit without touching production-sensitive workflows.
Files changed: apps/dev-erp/src/pages/Dashboard/Dashboard.jsx, apps/dev-erp/src/pages/Settings/Settings.jsx, docs/platform/codebase-cleanup-audit.md, docs/platform/platform-progress-log.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Low-risk cleanup only. Auth, permissions, rent/payment records, accounting, invoices, reports, email workflows, AI/productivity endpoints, APIs, database schema, and production workflows are unchanged.
Testing done: `pnpm --filter @faako/dev-erp run lint`.
Rollback notes: Revert the listed Dev ERP cleanup edits. No data rollback is required.
Next step: Shared UI system cleanup and extraction.

### Notification service foundation

Date: 2026-05-11
Feature/change name: Notification service foundation
Apps affected: Dev ERP Appointments email-link draft
What changed: Added `@faako/notifications` and wired the Appointments page's existing email-link action to use the shared customer-safe booking confirmation draft formatter. The action remains a user-triggered `mailto:` draft and does not send automated email.
Why it changed: Give Dev ERP a shared notification-text foundation before future automated reminders, appointment notifications, or email/WhatsApp/SMS work, while keeping live operational customer data privacy-safe.
Files changed: packages/notifications/package.json, packages/notifications/src/index.js, packages/notifications/src/constants/channels.js, packages/notifications/src/constants/types.js, packages/notifications/src/constants/statuses.js, packages/notifications/src/constants/index.js, packages/notifications/src/helpers/safeText.js, packages/notifications/src/helpers/channelAvailability.js, packages/notifications/src/helpers/index.js, packages/notifications/src/templates/customerMessages.js, packages/notifications/src/templates/index.js, packages/notifications/test/notifications.test.mjs, packages/notifications/README.md, apps/dev-erp/package.json, apps/dev-erp/src/pages/Bookings/Bookings.jsx, pnpm-lock.yaml, README.md, apps/dev-erp/README.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Customer-safe message templates only. No automated email, WhatsApp, SMS, notification persistence, Resend behavior change, backend send behavior change, booking/calendar behavior change, rent/payment behavior change, auth change, permission change, or schema change.
Testing done: `pnpm --filter @faako/notifications run test`; `pnpm --filter @faako/dev-erp run build`; documentation review. Manual checks documented for appointment link email draft text and unchanged backend send/booking/calendar/rent behavior.
Rollback notes: Remove the Dev ERP Appointments notification import/mailto draft usage, remove the app dependency on `@faako/notifications`, remove the shared package if not used elsewhere, and remove related README/docs entries.
Next step: delivery/map helper foundation.

### Offline conflict review and sync reliability

Date: 2026-05-11
Feature/change name: Offline conflict review and sync reliability
Apps affected: Dev ERP Settings
What changed: Added the shared `SyncReviewPanel` to Dev ERP Settings and expanded `@faako/offline-sync` with queue summary, retry, cancel, mark-resolved, last-error, and conflict metadata helpers. The panel shows local Dev ERP queue counts and review cards for failed or needs-review queue records without exposing raw queue payloads.
Why it changed: Dev ERP is fully live with real operational data, so failed or conflicting offline rent payment queue records need visible recovery paths instead of being hidden inside browser-local storage.
Files changed: packages/offline-sync/src/constants/syncStates.js, packages/offline-sync/src/storage/queueStorage.js, packages/offline-sync/src/storage/queueActions.js, packages/offline-sync/src/storage/index.js, packages/offline-sync/src/status/queueSummary.js, packages/offline-sync/src/status/index.js, packages/offline-sync/src/hooks/useSyncQueueSummary.js, packages/offline-sync/src/hooks/useQueuedActionRetry.js, packages/offline-sync/src/hooks/useQueuedActionCancel.js, packages/offline-sync/src/hooks/index.js, packages/offline-sync/src/components/SyncConflictCard.js, packages/offline-sync/src/components/SyncReviewPanel.js, packages/offline-sync/src/components/index.js, packages/offline-sync/test/offlineSync.test.mjs, apps/dev-erp/src/pages/Settings/Settings.jsx, packages/offline-sync/README.md, README.md, apps/dev-erp/README.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: Local queued data only.
Security impact: Improves visibility and recovery for offline actions. Retry re-arms local queue items for existing sync paths; server validation, auth, permissions, rent/payment validation, organization scoping, reports, and final writes remain server-owned.
Testing done: `pnpm --filter @faako/offline-sync run test`; `pnpm --filter @faako/dev-erp run build`; documentation review. Manual checks documented for Settings Sync Review counts, retry, cancel, mark-resolved, scoped queue filtering, and unchanged online rent/settings workflows.
Rollback notes: Remove the Sync Review panel from Settings, remove shared review helpers/components if no longer needed, and revert related README/docs/test updates. Existing rent payment queue creation and sync paths remain app-owned.
Next step: WhatsApp receipt sharing.

### Offline booking queue reviewed

Date: 2026-05-11
Feature/change name: Offline booking queue foundation
Apps affected: Dev ERP documentation only
What changed: Reviewed Dev ERP Bookings/Appointments for offline booking queue applicability and documented that no current manual booking create/update/status workflow is safe to wire in this phase. The reviewed surface remains online-only because it focuses on appointment visibility, settings, booking links, and Google Calendar sync/disconnect actions.
Why it changed: Keep the ERP-wide offline booking rollout explicit without forcing offline queues into live calendar/settings/integration workflows that need a separate capability and conflict review.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md
Data impact: None.
Security impact: Server remains booking/calendar source of truth. Dev ERP booking/settings/calendar workflows remain online-only; auth, permissions, operational records, reports, Google Calendar integration, and API behavior are unchanged.
Testing done: Documentation review and Dev ERP booking-surface search. No Dev ERP build was required because no Dev ERP runtime files changed.
Rollback notes: Remove this documentation note if Dev ERP later gains a reviewed manual booking create/update/status surface and a separate offline implementation plan.
Next step: Offline conflict review and sync reliability (completed 2026-05-11).

### Offline inventory adjustment queue reviewed

Date: 2026-05-11
Feature/change name: Offline inventory adjustment queue
Apps affected: Dev ERP documentation only
What changed: Reviewed Dev ERP for inventory/stock adjustment surfaces and documented that no current inventory adjustment workflow is safe or applicable for offline queue wiring in this phase. No Dev ERP runtime code changed.
Why it changed: Keep the ERP-wide offline inventory queue rollout explicit without forcing stock concepts into Dev ERP's live rent, accounting, invoicing, reporting, and productivity workflows.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md
Data impact: None.
Security impact: Server remains source of truth. Dev ERP inventory adjustments remain unwired; auth, permissions, rent/payment records, reports, accounting, invoices, and API behavior are unchanged.
Testing done: Documentation review and Dev ERP inventory-surface search. No Dev ERP build was required because no Dev ERP runtime files changed.
Rollback notes: Remove the documentation note if Dev ERP later gains a reviewed inventory adjustment surface and a separate implementation plan.
Next step: Offline booking queue foundation.

### Queued offline manual payments

Date: 2026-05-11
Feature/change name: Queued offline manual payments
Apps affected: Dev ERP Rent payment recording
What changed: Dev ERP Rent now queues new offline rent payment submissions as `RECORD_PAYMENT` actions using `@faako/offline-sync`. Queued records include the tenant/rent reference, amount, payment month, method/reference/notes, idempotency metadata, user/org scope, and pending status. When online returns, Dev ERP submits queued payments to the existing `/api/rent/payments` endpoint and clears queue items only after confirmed success. Existing rent payment edits remain online-only. UI notices show offline payment saved, pending sync, syncing, synced, needs review, and sync failed states.
Why it changed: Allow authenticated rent managers to preserve new rent payment submissions during unstable internet while preserving existing online rent payment behavior and server-side auth, permission, tenant, balance, notification, and report validation.
Files changed: apps/dev-erp/src/pages/Rent/offlineRentPaymentQueue.js, apps/dev-erp/src/pages/Rent/Rent.jsx, packages/offline-sync/README.md, README.md, apps/dev-erp/README.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: Local queued data only until server sync.
Security impact: Server remains source of truth. Queueing requires authenticated user/org context, does not update balances offline, does not trigger notifications/accounting/report effects offline, does not edit existing payment records offline, and does not bypass auth, permissions, tenant scoping, payment validation, or organization isolation.
Testing done: `@faako/offline-sync` node tests, Dev ERP Vite build, package export import check, and documentation review. Manual checks documented for offline rent payment queueing, pending/syncing/synced/needs-review/sync-failed notices, online-only edits, and unchanged online rent payment recording.
Rollback notes: Remove the Dev ERP rent payment queue helper, offline branch, sync effects, and queue notices from Rent, then return rent payments to online-only behavior. Existing online rent payment recording remains unchanged.
Next step: Offline inventory adjustment queue.

### Offline Foundation Wave

Date: 2026-05-10
Feature/change name: Offline Foundation Wave
Apps affected: Dev ERP shell/status presentation
What changed: Added shared `@faako/offline-sync` infrastructure and replaced Dev ERP's local online/offline listener with the shared passive online/offline hook plus a visible topbar indicator.
Why it changed: Prepare future offline-safe ERP workflows while keeping Dev ERP rent payments, invoices, accounting, reports, public invoice links, auth, permissions, APIs, and persistence unchanged.
Files changed: packages/offline-sync/package.json, packages/offline-sync/README.md, packages/offline-sync/src/index.js, packages/offline-sync/src/constants/syncStates.js, packages/offline-sync/src/constants/queueActionTypes.js, packages/offline-sync/src/constants/conflictStatuses.js, packages/offline-sync/src/constants/storageConstants.js, packages/offline-sync/src/constants/index.js, packages/offline-sync/src/types/offlineQueueTypes.js, packages/offline-sync/src/types/syncMetadataTypes.js, packages/offline-sync/src/types/index.js, packages/offline-sync/src/storage/indexedDb.js, packages/offline-sync/src/storage/queueStorage.js, packages/offline-sync/src/storage/index.js, packages/offline-sync/src/retry/retryMetadata.js, packages/offline-sync/src/status/onlineStatus.js, packages/offline-sync/src/status/syncStatus.js, packages/offline-sync/src/status/index.js, packages/offline-sync/src/hooks/useOnlineStatus.js, packages/offline-sync/src/hooks/useSyncStatus.js, packages/offline-sync/src/hooks/index.js, packages/offline-sync/src/components/OfflineStatusBadge.js, packages/offline-sync/src/components/PendingSyncBadge.js, packages/offline-sync/src/components/SyncStatusBanner.js, packages/offline-sync/src/components/index.js, packages/offline-sync/test/offlineSync.test.mjs, apps/dev-erp/package.json, apps/dev-erp/src/App.jsx, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, README.md, pnpm-lock.yaml
Data impact: None.
Security impact: Offline infrastructure only, no unsynced production writes yet. Dev ERP auth, permissions, organization isolation, backend validation, API behavior, database schema, public routes, and production workflows remain unchanged.
Testing done: `@faako/offline-sync` node tests, package export import checks, Dev ERP Vite build, and documentation review. Manual checks documented for the online/offline indicator and unchanged submit flows.
Rollback notes: Restore Dev ERP's previous local online/offline listener if needed, remove the topbar indicator, remove the app dependency on `@faako/offline-sync`, remove the shared package if needed, and remove related documentation references. Dev ERP business workflows remain unaffected.
Next step: Offline POS/payment draft integration.

### Shared Finance Foundation Wave

Date: 2026-05-10
Feature/change name: Shared Finance Foundation Wave
Apps affected: Dev ERP display layer
What changed: Expanded `@faako/finance` with shared pure finance helpers and adopted shared currency formatting helpers in Dev ERP Rent and Invoicing display utilities only.
Why it changed: Standardize finance terminology and presentation before any future shared payment or receipt service work while preserving live Dev ERP rent payment, invoice, accounting, report, public-token, and balance behavior.
Files changed: packages/finance/package.json, packages/finance/README.md, packages/finance/src/index.js, packages/finance/src/constants/paymentMethods.js, packages/finance/src/helpers/currency.js, packages/finance/src/helpers/normalization.js, packages/finance/src/helpers/balances.js, packages/finance/src/helpers/metadata.js, packages/finance/src/helpers/index.js, packages/finance/src/receipts/formatters.js, packages/finance/src/receipts/index.js, packages/finance/test/financeHelpers.test.mjs, apps/dev-erp/package.json, apps/dev-erp/src/pages/Rent/Rent.jsx, apps/dev-erp/src/pages/Invoicing/Invoicing.jsx, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, README.md, pnpm-lock.yaml
Data impact: None.
Security impact: Standardizes finance terminology and presentation only. No Dev ERP auth, permissions, payment persistence, receipt creation, invoice persistence, rent balance calculations, report behavior, public routes, API behavior, database schema, routes, or production workflows changed.
Testing done: `@faako/finance` node tests, package export import checks, Dev ERP Vite build, and documentation review. Manual display checks documented for Dev ERP Rent and Invoicing currency display.
Rollback notes: Revert the Dev ERP Rent/Invoicing display-helper imports, remove the app dependency on `@faako/finance`, remove the shared package helper additions if needed, and restore local display formatting. Live Dev ERP rent/payment/invoice/report workflows are unaffected.
Next step: Offline Foundation Wave.

### Dev ERP shared finance constants types foundation noted

Date: 2026-05-10
Feature/change name: Dev ERP shared finance constants types foundation noted
Apps affected: Dev ERP documentation only
What changed: Added the shared `@faako/finance` constants/types foundation and documented Dev ERP as an affected future consumer. The package defines shared payment methods, payment statuses, receipt statuses, finance statuses, and documented payment/receipt/transaction metadata shapes, but Dev ERP runtime code does not import it yet.
Why it changed: Prepare a safe shared terminology layer before any future Dev ERP rent payment, accounting, invoice, public-token, report, receipt, or balance adapter work.
Files changed: packages/finance/package.json, packages/finance/src/index.js, packages/finance/src/constants/paymentMethods.js, packages/finance/src/constants/paymentStatuses.js, packages/finance/src/constants/receiptStatuses.js, packages/finance/src/constants/financeStatuses.js, packages/finance/src/constants/index.js, packages/finance/src/types/paymentTypes.js, packages/finance/src/types/receiptTypes.js, packages/finance/src/types/transactionTypes.js, packages/finance/src/types/index.js, packages/finance/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-progress-log.md, docs/platform/platform-status.md, README.md, pnpm-lock.yaml
Data impact: None.
Security impact: Standardizes finance terminology and future integration safety. No Dev ERP auth, permissions, payment calculations, receipt generation, invoice behavior, rent balances, reports, public routes, APIs, database schema, routes, or workflows changed.
Testing done: Package export import check and documentation review.
Rollback notes: Remove `packages/finance` and related documentation references. Dev ERP will continue using current app-owned constants and payment/rent/invoice behavior.
Next step: Shared finance helper utilities.

### Dev ERP shared payment receipt architecture plan added

Date: 2026-05-10
Feature/change name: Dev ERP shared payment receipt architecture plan added
Apps affected: Dev ERP
What changed: Added Dev ERP to the shared Payment and Receipt architecture plan as a fully live ERP app with rent payments, operational records, reports, accounting paid state, invoice/public-token behavior, missing dedicated immutable receipt flow, and rent/report balance risks.
Why it changed: Dev ERP rent payments, invoices, accounting entries, public invoice links, reports, and balances need a safe shared-architecture plan before any shared payment/receipt constants, types, wrappers, packages, gateways, or migrations are introduced.
Files changed: docs/platform/shared-payment-receipt-architecture.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, README.md
Data impact: Documentation-only.
Security impact: Creates safety plan for future shared payment/receipt services. No auth, permissions, payment logic, receipt generation, invoice behavior, rent balances, reports, public routes, APIs, database schema, routes, or runtime behavior changed.
Testing done: Documentation review against the Dev ERP order/payment/receipt workflow review.
Rollback notes: Remove the shared architecture plan and related Dev ERP progress-log, implementation-note, and README references if this planning baseline needs to be withdrawn.
Next step: Implement shared payment/receipt constants and types only.

### Dev ERP order payment receipt workflow review added

Date: 2026-05-10
Feature/change name: Dev ERP order payment receipt workflow review added
Apps affected: Dev ERP
What changed: Added a documentation-only review that maps Dev ERP rent payment, accounting, invoice, public invoice view, report-adjacent finance flows, receipt gaps, balance calculations, shared dependencies, high-risk areas, security considerations, future platform extraction opportunities, package extraction order, rollback considerations, and manual testing.
Why it changed: Dev ERP is fully live with real operational data. Rent payments, invoices, accounting entries, reports, public invoice tokens, and balance calculations need a documented source-of-truth map before any shared payment/receipt/finance/order foundation is introduced.
Files changed: docs/apps/dev-erp/order-payment-receipt-workflow-review.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, apps/dev-erp/README.md
Data impact: Documentation-only.
Security impact: Improves finance/payment workflow understanding. No auth, permission, payment, invoice, rent, accounting, report, API, database, public-route, or runtime behavior changed.
Testing done: Documentation review against current Dev ERP rent payment, accounting, invoice, public invoice, report, and Prisma model code paths.
Rollback notes: Remove the workflow review file and related README/progress-log/implementation-note references if this review baseline needs to be withdrawn.
Next step: Shared payment/receipt architecture foundation.

### Dev ERP Finance grouping reviewed as pending

Date: 2026-05-10
Feature/change name: Dev ERP Finance grouping reviewed as pending
What changed: Reviewed Dev ERP Finance grouping against the finance consolidation plan and documented grouping as pending rather than forcing a live navigation change. Accounting and Invoicing remain separate visible routes, Rent Payments remain under Rent, Reports remain under Reports, and public invoice views remain outside authenticated navigation assumptions.
Why it changed: Dev ERP finance/rent workflows are fully live with real data. Grouping rent payments, invoices, reports, and accounting/payment summaries needs a live workflow and capability review before implementation.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/finance-consolidation-plan.md
Data impact: None.
Security impact: No permission or payment logic changes. Documentation-only review for Dev ERP; existing backend capabilities, public invoice token behavior, rent-only access, and reporting access remain unchanged.
Testing done: Documentation review against current Dev ERP finance registry, routes, and finance consolidation plan.
Rollback notes: Remove this progress-log entry and pending notes if Dev ERP Finance grouping is later implemented directly.
Next step: Orders/Payments/Receipts shared workflow review.

### Dev ERP Finance consolidation plan added

Date: 2026-05-10
Feature/change name: Dev ERP Finance consolidation plan added
What changed: Added a planning-only Finance consolidation plan for Dev ERP covering current accounting, invoicing, rent payment, report, and public invoice routes; workflow mapping; target Finance structure; high-risk areas; data dependencies; security considerations; implementation order; rollback strategy; manual testing; and future shared platform opportunities.
Why it changed: Dev ERP finance and rent payment workflows are fully live with real data. A safe plan is needed before any future grouping implementation touches accounting, invoices, rent payments, reports, public invoice access, backend capabilities, or data dependencies.
Files changed: docs/apps/dev-erp/finance-consolidation-plan.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, apps/dev-erp/README.md
Data impact: None. Planning-only documentation.
Security impact: Planning for safer finance workflows. No auth, permission, payment, invoice, accounting, rent payment, database, route, public invoice, or runtime behavior changed.
Testing done: Documentation review against current Dev ERP finance routes, Prisma models, backend APIs, and registry metadata.
Rollback notes: Remove the Finance consolidation plan and related README/progress-log/implementation-note entries if the planning baseline needs to be withdrawn.
Next step: Low-risk Finance grouping implementation.

### Dev ERP Bookings/Rentals/Schedule consolidation reviewed as unchanged

Date: 2026-05-10
Feature/change name: Dev ERP Bookings/Rentals/Schedule consolidation reviewed as unchanged
What changed: Reviewed Dev ERP booking/rent/scheduling routes and documented this consolidation as unchanged rather than forcing a navigation change. `/bookings` is already nested under Rent as Appointments, and no separate rentals or schedule route exists to safely group under a new Bookings module in this low-risk phase.
Why it changed: Apply Bookings/Rentals/Schedule consolidation only where safe while preserving Dev ERP live navigation, rent-only user behavior, auth, backend capabilities, and operational workflows.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/module-consolidation-plan.md
Data impact: None.
Security impact: No permission changes. Documentation-only review for Dev ERP.
Testing done: Documentation review against the current Dev ERP registry and route declarations.
Rollback notes: Remove this progress-log entry and pending notes if Dev ERP Bookings/Rentals/Schedule consolidation is later implemented directly.
Next step: Finance consolidation planning.

### Dev ERP Settings consolidation reviewed as unchanged

Date: 2026-05-10
Feature/change name: Dev ERP Settings consolidation reviewed as unchanged
What changed: Reviewed Dev ERP settings/config/admin routes and documented Settings consolidation as unchanged rather than forcing a navigation change. The live app currently has `/settings` as its Settings module, while system health and audit logs remain under Reports.
Why it changed: Apply Settings consolidation only where safe while preserving Dev ERP live navigation, auth, backend capabilities, and operational workflows.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/module-consolidation-plan.md
Data impact: None.
Security impact: No permission changes. Documentation-only review for Dev ERP.
Testing done: Documentation review against the current Dev ERP registry and route declarations.
Rollback notes: Remove this progress-log entry and pending notes if Dev ERP Settings consolidation is later implemented directly.
Next step: Bookings/Rentals consolidation planning or Finance consolidation planning.

### Dev ERP Team consolidation reviewed as pending

Date: 2026-05-10
Feature/change name: Dev ERP Team consolidation reviewed as pending
What changed: Reviewed Dev ERP team/user/staff/admin routes and documented Team consolidation as pending rather than forcing a navigation change. User Control and Profile remain separate in behavior because they have different access assumptions, and Dev ERP is fully live with real operational data.
Why it changed: Apply the lowest-risk consolidation only where safe while preserving Dev ERP live navigation, auth, capability, and public-route behavior.
Files changed: apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md, docs/apps/dev-erp/module-consolidation-plan.md
Data impact: None.
Security impact: No permission changes. Documentation-only review for Dev ERP.
Testing done: Documentation review against current Dev ERP registry and route declarations.
Rollback notes: Remove this progress-log entry and pending notes if Dev ERP Team consolidation is later implemented directly.
Next step: Settings consolidation or Bookings consolidation planning.

### Dev ERP module consolidation plan added

Date: 2026-05-10
Feature/change name: Dev ERP module consolidation plan added
What changed: Added a planning-only module consolidation plan for Dev ERP covering current routes, target module structure, top-level modules, grouped modules, legacy routes, risks, data/security impact, implementation order, rollback notes, and manual testing.
Why it changed: Create a safe implementation guide before consolidating overlapping live Dev ERP modules such as Finance, Reports, Team, Rent/Appointments, and Organizations.
Files changed: docs/apps/dev-erp/module-consolidation-plan.md, docs/apps/dev-erp/progress-log.md, apps/dev-erp/README.md
Data impact: None. Planning-only documentation.
Security impact: None. Planning-only documentation; future implementation must preserve auth, sessions, CSRF, backend capabilities, organization scoping, and public-route behavior.
Testing done: Documentation review against current Dev ERP registry and route declarations.
Rollback notes: Remove the Dev ERP module consolidation plan and related README/progress-log entries if the planning baseline needs to be withdrawn.
Next step: App-specific module consolidation.

### Dev ERP shared shell wrapper foundation added

Date: 2026-05-10
Feature/change name: Dev ERP shared shell wrapper foundation added
What changed: Adopted shared ERP topbar, page-content, mobile-bottom-nav, and status-badge wrappers in the Dev ERP app shell while keeping Dev ERP sidebar behavior, routes, auth, notification polling, offline banner, and business workflows unchanged.
Why it changed: Align the fully live Dev ERP system with the shared ERP shell/layout foundation without changing production behavior or live-data workflows.
Files changed: apps/dev-erp/src/App.jsx, apps/dev-erp/src/components/SideNav.jsx, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Structural UI standardization only. No auth, route, permission, API, database, or data access behavior changed.
Testing done: Documentation review and Dev ERP shell/build checks.
Rollback notes: Revert the Dev ERP wrapper imports/usages and documentation updates; keep all route, auth, and backend files untouched.
Next step: App-specific module consolidation.

### Dev ERP module visibility and state layer added

Date: 2026-05-10
Feature/change name: Dev ERP module visibility and state layer added
What changed: Added default module visibility/state metadata to the Dev ERP admin registry and updated sidebar/mobile navigation adapters/components to ignore hidden modules, carry enabled/state/visibility metadata, and render subtle disabled, internal, coming-soon, and experimental badges/classes when present.
Why it changed: Prepare the fully live Dev ERP system for future hidden modules, disabled modules, internal-only modules, experimental modules, org-level toggles, permissions integration, and SaaS plan/module gating without changing current routes, API permissions, backend capabilities, or live data behavior.
Files changed: apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/components/SideNav.jsx, apps/dev-erp/src/App.jsx, apps/dev-erp/src/index.css, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Prepares future controlled feature exposure. No access control enforcement changed.
Testing done: Documentation review, registry helper checks, Dev ERP navigation export checks, and Dev ERP build checks.
Rollback notes: Revert the Dev ERP registry state defaults, adapter metadata, badge/disabled UI additions, and documentation updates; keep existing route files untouched.
Next step: App-specific module consolidation.

### Dev ERP navigation wired to admin module registry

Date: 2026-05-10
Feature/change name: Dev ERP navigation wired to admin module registry
What changed: Wired Dev ERP sidebar and mobile navigation to read from `src/config/adminModules.js` through `src/app/navigation.js`, preserving current labels, links, module-access filtering, rent-only navigation, and legacy route targets.
Why it changed: Move Dev ERP navigation toward the shared ERP registry model without changing live routes, auth behavior, API permissions, backend capabilities, or page logic.
Files changed: apps/dev-erp/src/config/adminModules.js, apps/dev-erp/src/app/navigation.js, apps/dev-erp/src/components/SideNav.jsx, apps/dev-erp/src/App.jsx, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None.
Security impact: Navigation preparation only, no access control enforcement yet.
Testing done: Registry helper import checks, visible module/dedupe checks, Dev ERP navigation export checks, legacy route target checks, and Vite build to `/private/tmp/dev-erp-registry-build`.
Rollback notes: Restore the previous static `NAV_ITEMS`, `MOBILE_TAB_ITEMS`, rent-only arrays, and component metadata changes; keep all existing routes untouched.
Next step: Module visibility and enable/disable preparation.

### Dev ERP admin module registry foundation added

Date: 2026-05-10
Feature/change name: Dev ERP admin module registry foundation added
What changed: Added a metadata-only Dev ERP admin module registry for home, dashboard, rent, customers, payments, reports, users, and settings.
Why it changed: Create the foundation for a consistent ERP module registry without changing current navigation, route guards, API permissions, backend capabilities, or app behavior.
Files changed: apps/dev-erp/src/config/adminModules.js, apps/dev-erp/package.json, pnpm-lock.yaml, apps/dev-erp/README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None. Registry-only foundation.
Security impact: None. No auth, API permissions, or data access changed.
Testing done: Registry helper import and lookup checks.
Rollback notes: Remove the Dev ERP registry file and related documentation if the foundation needs to be reverted.
Next step: Review Dev ERP live routes and permissions before any future registry wiring.

### Corrected Dev ERP production status

Date: 2026-05-10
Feature/change name: Corrected Dev ERP production status
What changed: Updated Dev ERP documentation to classify the app as fully live, production-sensitive, and containing real operational data. Expanded high-risk areas to include auth, API permissions, operational records, rent/payment records, customer/client data, reports, environment variables, database migrations, email workflows, and AI/productivity endpoints.
Why it changed: The previous documentation understated Dev ERP's production status by describing it as demo/internal. The docs now reflect the actual operational risk profile.
Files changed: apps/dev-erp/README.md, README.md, docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/pre-deploy-checklist.md, docs/apps/dev-erp/implementation-notes.md, docs/platform/platform-status.md, docs/platform/platform-progress-log.md, docs/platform/pre-deploy-checklist.md
Data impact: Documentation-only.
Security impact: Improves production safety classification.
Testing done: Documentation review.
Rollback notes: Revert this documentation entry and the related wording changes if Dev ERP status needs to be reclassified.
Next step: Create REEBS admin module registry.

### Documentation foundation added

Date: 2026-05-10
Feature/change name: Documentation foundation added
What changed: Added the standard app documentation set for progress tracking, system status, deploy readiness, and implementation notes.
Why it changed: Establish a consistent documentation baseline for Dev ERP as part of the Faako monorepo platform.
Files changed: docs/apps/dev-erp/progress-log.md, docs/apps/dev-erp/system-status.md, docs/apps/dev-erp/pre-deploy-checklist.md, docs/apps/dev-erp/implementation-notes.md
Data impact: None. Documentation-only change.
Security impact: None. No auth, permission, secret, or runtime behavior changed.
Testing done: Documentation structure reviewed for consistency.
Rollback notes: Remove the added Dev ERP documentation files if this documentation foundation needs to be reverted.
Next step: Keep this log updated for internal ERP features, demos, backend changes, migrations, and deployment changes.


## 2026-11-18 — Single-owner operational workflows (PR #201)

- New manually confirmed invoice payments post atomically with the immutable ledger, invoice balance, accounting projection, idempotency claim and audit record. The same owner can reverse them. Historical pending receipts still require explicit posting or rejection; deployment does not mutate existing records.
- Legacy proposal readiness checkboxes are no longer part of the interface; existing readiness metadata and client acceptance remain intact. Internal Review is a legacy status, not a new workflow step.
- New tasks default to the sole available assignee when there is one. An unassigned incident is owned by the authorized operator when acknowledged or resolved; existing assignments are retained. Role assignment is removed from the normal incident interface. Existing configured alert channels and escalation policies remain unchanged. Converted onboarding projects already default to the current authorized owner.
- No schema migration. Preserve authentication, organization boundaries, immutable posting protections, duplicate and overpayment validation, client acceptance and sync-conflict review. CI and staging single-owner QA are required before merge.
