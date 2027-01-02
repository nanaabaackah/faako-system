# Dev ERP changelog

## 1.2.0 (2 January 2027)

**Added**
- Portfolio image uploads: upload JPEG, PNG or WebP images (up to 15 MB each, 200 MB in total) in Media & Documents or straight from any image field's picker. Each is saved as WebP, at most 2400 px, with location and camera details removed. Uploaded images reach the site when you preview or publish; an image the draft or a publication uses can't be deleted.

## 1.1.0 (1 January 2027)

**Added**
- Portfolio editor groundwork: a `portfolio` permission (Admins only), storage for the portfolio draft and its saved versions, and an import of the live site's content as the first draft, draft saving with version history and restore.
- A Portfolio module under a new Content menu group, with Overview (import, draft status and version history with restore) and Profile (Home introduction, statistics, About page, contact details and their search listings). Edits save automatically once they pass the content checks; publishing comes later.
- Portfolio > Experience & Skills: the Home timeline, services and skill logos; the résumé's roles and highlights, figures, skill groups, certifications, top details and search listing; and the About page lists.
- Portfolio > Projects & Case Studies: project cards on Home, Projects, Résumé and About, the Projects page search listing, and each case study's text, images, facts, sections, diagram text, buttons and search listing. Case study addresses stay fixed.
- Portfolio > Articles: the Blog page's featured article, article cards (including their buttons), quick notes, reading list and search listing, and each article page's text, tags, quick facts, sections and search listing. Article addresses stay fixed.
- Portfolio image fields are chosen from the site's own images, with thumbnails and search. Portfolio > Media & Documents lists every site image and how often the draft uses it.
- Portfolio > Media & Documents: upload the résumé PDF (up to 5 MB, checked to be a real PDF), download it, and see a warning when the résumé text changed after the upload.
- Portfolio publishing: Preview and Publish to the live site from Overview, with the current résumé PDF, a history of publications, and putting an earlier publication back. Off until set up; see docs/apps/dev-erp/portfolio-publishing-setup.md.
- A privacy check before every publish or preview: anything that looks like a secret stops it; new email addresses, repository links, internal addresses and prices are listed for a second look.

## 1.0.1 (31 December 2026)

**Added**
- Nightly archival of old System Health records, off until a checked backup restore date is set in `MONITORING_ARCHIVAL_BACKUP_VERIFIED_ON`.
- Each Paystack payment records Paystack's fee as a paid expense, labelled "Paystack fee", so Finance matches what reaches the bank. Clients still pay the amount due.

**Fixed**
- Settings > Finance saves the chosen currency.
- Unreadable primary buttons on the proposal pages, and the review summary that covered the proposal's buttons.

## 1.0.0 (21 December 2026)

First stable release.

**Added**
- Client records linked to projects, proposals, invoices, appointments and payment links.
- Finance pages for payments, expenses, transactions and reports, with an export.
- Appointment providers, working hours, time off, booking rules and optional client reminders.
- Business details, payment instructions and invoice defaults in Settings.
- A Notifications page with an inbox and a history of sent emails.
- A switch that turns Rent off without removing its records.
- Credit notes, expiring invoice links and online invoice payment.

**Changed**
- The menu is grouped, and each module has one submenu. Old addresses still work.
- Dashboard, Finance and the weekly report use the same totals.
- Issued invoices keep the business details they were sent with.
- Paid and invoiced ledger entries can be archived, but not deleted.
- Alert settings and report schedules are limited to the platform administrator.

**Not in this release**
- Portfolio editor, project milestones and documents, and client self-rescheduling.
