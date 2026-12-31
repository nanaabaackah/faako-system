# Data retention

Approved by the owner on 25 December 2026, using the proposed periods in
[travel-plans-v1.1.md](travel-plans-v1.1.md). These are business retention
targets, not statutory periods; confirm them against Ghana's Data Protection
Act and any other law that applies before switching retention on in production.

## Periods

| Record | What happens | When |
| --- | --- | --- |
| Unsuccessful enquiry | Personal details anonymised | 90 days after it was closed, if no proposal was accepted and it never became a travel pack |
| Travel plan (proposal or pack) | Personal details anonymised, with its enquiry once none of that enquiry's plans still need it | 12 months after the trip's end date |
| Standalone feedback | Personal details anonymised | 12 months after the trip's end date |
| Booking attachment | File deleted from private storage | 30 days after the trip's end date |
| Security activity | Audit entries deleted | 12 months |
| Expired or revoked staff sessions | Deleted | 7 days |
| Staging test records (staging only) | Enquiries, plans and standalone feedback anonymised | 60 days after creation |
| Verification codes | Cleared (existing job) | On expiry, use or lockout |
| Feedback private notes | Cleared (existing job) | 24 months, unless follow-up is open |
| Email queue entries | Deleted (existing jobs) | 60 days (review requests), 180 days (feedback) |

Completing or cancelling a trip doesn't change these periods. Owner closeout
summaries hold only staff and trip references and have no clean-up job yet.

Payments and fee terms are financial records and are never touched. They stay
for the applicable legal and contractual periods.

## What anonymising means

Records stay so reports, counts and money still add up. What goes:

- **Enquiry:** name, email, phone, answers, notes, questionnaire answers and
  correction requests. The destination, service, package, status and dates stay.
- **Travel plan:** traveller names and emails, client comments, the plan
  contents (which name the travellers), the plan title, the closeout note and
  cancellation reason. Closeout history reasons, notes and override reasons
  become "Removed". The reference, destination, dates, status, completion and
  cancellation dates, totals and payments stay.
- **Email history:** the address, name, subject and provider details. The
  template, status and dates stay.
  Questionnaire sends keep who sent them, when, the version and link expiry,
  none of which is the traveller's personal data.
- **Feedback:** name, email, review and private note. The rating stays. A review
  the traveller agreed to share that is on the website stays there.

Anonymising can't be undone, except by restoring a backup taken before the run.

**Security activity** means sign-ins, sign-outs, denied access, session
revocations, invitations, role changes, support access and client link use.
Approvals, sending, payments and publishing are business evidence and stay.

## Holds

Owners and Superadmins can put an enquiry or travel plan on hold, with a
reason, from its page in the CMS. A held record, and the enquiry or plans linked
to it, are skipped until the hold is released. Every hold and release is in the
audit log. **Activity → Data retention** lists what is on hold and what a run
would change now.

## How it runs

- **Where:** the notification worker runs one bounded batch a day (up to 50
  records per category, 500 audit entries and 500 sessions). Each record is
  anonymised in its own transaction.
- **Counting only by default:** until `TWE_RETENTION_ENABLED=true` is set on
  the worker, a run only counts. The CMS shows the counts as "Counting only".
- **Who decides:** eligibility is decided in the database
  (`047_data_retention.sql`), so a hold or a date that hasn't passed always
  wins. The app's database role can call only the entry points, never the
  redaction helpers.
- **Locked history:** history tables stay append-only. The one exception is
  these functions, running as the table owner.
- **Booking attachments:** only removed when the worker has private storage
  access. Uploads are currently switched off, so there are none.
- **Logs:** each run logs `retention.run` with its counts. A failure logs
  `retention.run_failed` and is retried the next day.

## Switching it on

1. Run migration 047 (staging's deploy step applies it).
2. On staging, open **Activity → Data retention** and check the counts. Put any
   test records you want to keep on hold.
3. Take a fresh backup, then set `TWE_RETENTION_ENABLED=true` on the staging
   notification worker and redeploy it.
4. The next day, check that the counts dropped and that anonymised records open
   read-only with the "Personal details removed" notice.
5. Production is a separate decision. Confirm the periods first, take a backup,
   then set the flag on the production worker.

## Provider settings (outside the app)

These are configured on the provider dashboards, not in code. Check them
there; this repository is not proof they're set.

- **Railway logs:** 30 days (provider default).
- **Railway backups:** proposed rolling 30 days.
- **R2 objects:** website build archives and media aren't personal data.
  Lifecycle rules can't follow trip dates, so attachments are removed by the job
  above.

## Privacy notice wording

The published Privacy page is managed in the CMS. Suggested replacement for
**Retention and access**, for the owner to review, edit and publish:

> We keep enquiry details for 90 days after an enquiry closes without a booking,
> and trip details for 12 months after the trip ends. After that we remove
> names, contact details and answers, and keep only anonymous records for
> reporting. Payment records are kept for as long as the law requires. Booking
> attachments are deleted 30 days after the trip. We may keep a record longer
> while a dispute or refund is open. Authorised staff access is restricted by
> role. Contact us about access, correction or deletion.
