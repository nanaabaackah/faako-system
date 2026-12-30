# Post-trip feedback and reviews — v1.1.0 audit and implementation plan

Status: **implemented, awaiting CI and staging acceptance** (22 Dec 2026; owner
approved D1–D13 as recommended). See section 14 for how the build differs from
this plan. Priority: P1 for v1.1.0. Production promotion of v1.1.0 waits
for this feature, its CI and its staging acceptance.

## 1. What exists today

| Area | Today | Reuse |
|---|---|---|
| Website reviews | `reviews` array on the Home page content (max 30): `preview`, `more`, `fullReview`, optional `rating` 1–5. No name, no source, no consent record. Edited in Pages › Home, published with the static site build. Three approved reviews are the fallback (`approvedTravellerReviews`). Shown by `TravellerReviews.astro` (carousel, star icons, "Read full review" dialog). | Keep the records, schema and component. Extend the schema; move editing to Feedback & Reviews. |
| Trips | `twe.travel_plans` (proposal or pack stage) with approved trip `end_date` (a date, no time zone) and amendments. Statuses: draft → delivered. **No cancelled status**; plans can be archived. | Eligibility from the approved revision and its end date. |
| Travellers | `proposal_participants` (name, email per revision) and `travel_pack_shares` (one per recipient, generation, revocation). | One feedback request per recipient email. |
| Client access | Pack links expire at the start of day 8 after the end date (Ghana/UTC). Six-digit code once, then a remembered HttpOnly cookie for the life of the link. Keyed HMAC capabilities per share. | Same verification. A separate, narrower feedback capability after expiry. |
| Email | Resend sender, outboxes with leases, bounded retries and message IDs; Resend webhooks record delivery. Transactional templates editable in Email templates (`transactional-templates.js`). | Four new templates; one new outbox. |
| Scheduling | The continuous notification worker already runs hourly jobs (link expiry, verification retention) and a daily retention batch. | Add an hourly feedback scheduler to the same worker. No new service. |
| Permissions | Editor: content write, no publish. Owner and Superadmin: publish. | Same split for review approval and publishing. |
| Settings | No settings store exists. | New small settings table (decision D9). |
| Dashboard | KPI cards linking to filtered lists. | One compact feedback row. |

Gaps: cancelled trips, settings storage, review provenance and consent, a
feedback-only capability that outlives pack access.

## 2. Approach

One feedback system with two entry points:

- **Inside the travel pack** (link still valid): a Feedback section appears in
  the pack navigation once the trip has ended. Same session, no extra code.
- **Standalone page** (`/feedback/<token>` on the website): for travellers whose
  pack link has expired or who never had one. It shows only the greeting, trip
  name, the form and the confirmation. No documents or itinerary.

Both use one shared `FeedbackForm` component in `@faako/ui`, one API, one
validation schema and one CMS area.

### Lifecycle

1. **Eligible:** a recipient of a delivered travel pack, or an accepted
   participant of an approved group proposal with no pack (D2). The plan is not
   cancelled or archived. The trip ended after the feature was activated.
2. **Scheduled:** `due_at` = end of the approved end date (D4) + request delay
   (48 h). Recomputed whenever an approved amendment changes the dates, while
   the request is still pending.
3. **Sent:** request email with a feedback link valid for 30 days.
4. **Reminder:** one, 7 days later, only if nothing has been submitted.
5. **Submitted:** rating, optional review, optional private note and optional
   publication consent. Reminders stop at once. A thank-you email is sent and
   staff are notified. A rating at or below the threshold (3) is flagged for
   follow-up.
6. **Moderation:** with consent, the review waits for approval by an Owner or
   Superadmin. Approval publishes it through the existing website publication.

Manual actions (Owner/Superadmin, and Editor if D10 allows): send now, resend
(new link generation, old one revoked), cancel, and create a standalone request
for a trip outside Travel Plans.

## 3. Database (one additive migration, `046_post_trip_feedback.sql`)

- `twe.feedback_settings`: one row per organisation and environment. Enabled
  flag, `activated_at`, request delay, reminder interval, maximum reminders,
  link validity, follow-up threshold, notification recipients (staff user IDs),
  `updated_by`.
- `twe.feedback_requests`: one per recipient and trip.
  - Plan and revision (nullable for standalone), recipient email and name, trip
    label, destination, end date.
  - Source (`automatic` or `manual`), `due_at`, status (`scheduled`, `sent`,
    `submitted`, `expired`, `cancelled`), link generation, `expires_at`,
    reminders sent, timestamps.
  - Unique on (organisation, environment, plan, recipient email) among
    non-cancelled requests, so retries and reruns cannot create a second one.
- `twe.feedback_responses`: the single source of truth for submissions.
  - One current response per request. Each correction is a new row and earlier
    rows are kept, so original wording is never lost.
  - Rating, review text, private note, consent flag, display-name choice,
    `submitted_at`.
- `twe.feedback_followups`: status changes (`reviewed`, `follow_up`,
  `resolved`) and internal notes, append-only.
- `twe.review_publications`: consent and moderation per response.
  - Status: `awaiting_approval`, `approved`, `published`, `unpublished`,
    `withdrawn`.
  - Featured flag, order, linked package or destination, approver, timestamps.
- `twe.feedback_outbox`: email jobs (request, reminder, thank-you, staff
  notice). The existing lease and retry pattern applies, keyed by request,
  kind and sequence so a job is never sent twice. Resend message IDs feed the
  existing delivery tracking.
- Retention: tokens hold no secret (HMAC-derived). Delivered outbox rows are
  pruned with the existing daily batch. Responses, consent and follow-up
  history are kept under the approved retention rules (D12).

## 4. API

Staff (`/api/agent/feedback`, organisation-scoped, permission-checked):

- List and filter: client, trip, destination, rating, date, feedback status and
  publication status.
- Detail, follow-up status and notes, manual send/resend/cancel, standalone
  request creation, settings read and update.
- Review approve/publish/unpublish/feature/reorder (Owner and Superadmin).
- Summary for the dashboard and reports: average rating, total, response rate
  over unique eligible recipients, pending, awaiting approval, follow-up,
  rating distribution, trends, and breakdowns by destination and trip.
- On a travel plan: feedback status per traveller, with send and resend.

Public, website origin only, rate-limited like the existing proposal and pack
routes:

- `GET /api/feedback/:token`: first name, trip name, whether a response
  exists, and the current rating if submitted. Nothing else.
- `POST /api/feedback/:token`: submit or correct, with an idempotency key.
- `POST /api/feedback/:token/withdraw`: withdraw publication consent.
- Inside the pack: the same handlers, authorised by the existing pack session
  for that recipient only. A traveller never sees another traveller's
  response.

Feedback tokens are HMAC capabilities: `purpose=feedback`, environment,
organisation, request ID, generation, recipient email and expiry. They come
from a new secret, `TWE_FEEDBACK_LINK_SECRET`. They grant feedback only, never
pack documents. Revoked, superseded or expired tokens are rejected with a
friendly expired state.

## 5. Scheduled processing

These run in the existing notification worker:

- **Hourly scheduler:** creates due requests for eligible trips completed since
  `activated_at`, recomputes `due_at` for pending requests after date changes,
  queues reminders and marks expired requests. Each step is one transactional,
  bounded batch, and unique constraints make reruns harmless.
- **Delivery:** one feedback job per tick, like the other outboxes.

There's no new Railway service and no extra polling interval. Historical trips
completed before activation are never queued automatically. Staff can send
them by hand.

## 6. Email templates

Under a new **Feedback** group in Email templates:

- **Post-trip feedback request** (client)
- **Feedback reminder** (client)
- **Feedback thank-you** (client)
- **New feedback** (staff)

Variables: first name, trip name, destination, completion date and (thank-you
and staff only) rating. The system adds the feedback link and button, so staff
can't remove them. The copy is warm and short and signed "Nana", like the other
client emails.

The button opens the pack's Feedback section while the pack link is valid, and
the standalone page otherwise. Emails go to the traveller. Staff copies follow
the existing routing rules.

## 7. CMS

A new **Feedback & Reviews** destination (Travel Management). It holds:

- **Overview:** KPIs, rating distribution, period filter, trends, and
  destination and trip breakdowns.
- **All feedback:** filtered list. Whole rows are clickable.
- **Pending requests:** with send, resend and cancel.
- **Awaiting approval.**
- **Published reviews:** feature and reorder, including the existing reviews.
- **Private feedback.**
- **Follow-up.**
- **Email history:** reuses the existing communication history.
- **Settings.**

Detail shows the client, the trip with a link to the plan, the rating, the
texts, consent, publication state, follow-up history and emails. Staff can't
edit a rating or a client's words. Reviews written by staff (the existing three
and any future ones) stay editable and are labelled as staff-entered.

Travel plan records gain a Feedback panel: status per traveller, rating if
submitted, and send or resend.

The dashboard gets one row of three cards: average rating, response rate and
needs follow-up. Each links to filtered records. The full set lives in
Overview, so the dashboard stays uncluttered.

Website reviews move out of Pages › Home into Published reviews. The Home page
keeps its heading and button copy.

## 8. Website

- `TravellerReviews.astro` keeps its design. It reads published reviews in
  their set order, shows the stored rating and the full text, and adds the
  approved display name.
- The review schema gains optional `displayName`, `destination`, `featured` and
  `source` (`staff` or a feedback response ID). Existing entries stay valid
  unchanged.
- Publishing or unpublishing a review queues one normal website publication.
  The site is static, so this is the existing build; it doesn't change how
  publication works.
- A new standalone page at `/feedback/[token]`, not indexed, using the shared
  form.

## 9. Security and privacy

- Backend enforcement on every route; frontend checks are UX only.
- Publication requires the client's consent **and** Owner or Superadmin
  approval. Without consent, publish isn't offered and the API refuses it.
  Feedback is never published automatically.
- Private notes, emails and trip details never reach public data or the
  website build.
- Consent, withdrawal, approval and publication are audited.
- Withdrawal unpublishes the review and queues the website update.
- Public routes are rate-limited per visitor and token. The form has no
  Turnstile because the token already proves inbox access.

## 10. Infrastructure and cost

- **Services:** none new. The API, notification worker, PostgreSQL, Resend,
  Cloudflare and the website build are unchanged.
- **Load:** one indexed hourly query and up to four emails per traveller per
  trip. Storage is a few kilobytes per response. Memory and CPU use doesn't
  change measurably.
- **Resend:** volume grows with completed trips. Check the plan's monthly
  allowance before activation.

New environment variables, per environment:

- `TWE_FEEDBACK_LINK_SECRET`: a server-only secret, distinct per environment.
  It goes on both the API and the worker.
- `TWE_FEEDBACK_ENABLED`: the hosted kill switch, `false` by default. The
  in-app setting still has to be enabled too.

Manual infrastructure actions:

1. Add both variables to the staging API and worker.
2. Deploy the migration before the code that needs it.
3. Approve the four templates.
4. Enable feedback in Settings on staging and run acceptance.
5. Repeat for production after approval.

## 11. Owner decisions (approved 22 Dec 2026)

| # | Decision | Recommendation |
|---|---|---|
| D1 | How a trip is marked cancelled (no status exists today) | A "Trip cancelled" action on a plan, audited, which also cancels pending feedback. Archived plans are excluded too. |
| D2 | Who gets a request | Each recipient of a delivered travel pack. With no pack, each participant who accepted an approved group proposal. |
| D3 | Travellers outside Travel Plans | Staff create a standalone request (name, email, trip, destination, end date), optionally from an enquiry. |
| D4 | "Trip completed" time zone | The end of the approved end date in Ghana time (UTC), matching pack link expiry. |
| D5 | Display name choices | The client picks at consent: first name + initial (default), first name only, or "Travel With Ease traveller". |
| D6 | Corrections | Allowed until the link expires. A correction to a published review unpublishes it until re-approved. |
| D7 | Feedback-only access after pack expiry | The feedback link alone, with no six-digit code. It exposes only first name and trip name. |
| D8 | Review editing location | Move from Pages › Home to Feedback & Reviews. Staff-entered reviews stay editable and labelled. |
| D9 | Settings storage | A new feedback settings table, editable by Owner and Superadmin. |
| D10 | Editor role | Can view feedback, add follow-up notes and send or resend requests. Can't change settings or approve or publish reviews. |
| D11 | Staff notification recipients | Chosen from active staff, defaulting to Owners. |
| D12 | Retention of feedback and consent history | Keep for the life of the client relationship. Purge private notes after 24 months unless follow-up is open. |
| D13 | Release timing | Build now inside v1.1.0 (P1). Production waits for this feature's staging acceptance. |

## 12. Delivery slices

Each slice is one commit and they ship as a single PR into `develop`, after D1–D13.

1. Migration and repository: settings, requests, responses, follow-ups,
   publications, outbox, constraints. Database tests.
2. Capabilities and public API: token, submit, correct, withdraw, rate limits.
3. Scheduler and outbox in the worker; the four templates.
4. Staff API: lists, filters, detail, actions, summary, settings, plan panel.
5. Shared `FeedbackForm` (accessible star radio group, keyboard and touch,
   button-level processing, confirmation), the pack section and the standalone
   page.
6. CMS Feedback & Reviews, the travel plan panel and the dashboard row.
7. Review moderation into the website reviews, plus publication.
8. Documentation, environment, acceptance scripts.

## 13. Acceptance checklist

Run on local and staging only, with test recipients. Never email real clients.

**Automated requests**

- [ ] Future trips get no request; completed trips get one at the configured delay.
- [ ] Cancelled and archived trips are excluded.
- [ ] Amended dates move pending requests.
- [ ] Trips completed before activation get nothing automatically; manual send works.
- [ ] Each group traveller gets their own link.
- [ ] Rerunning the scheduler or retrying delivery sends no duplicates.
- [ ] Reminders stop after submission; at most one reminder is sent.
- [ ] Manual send, resend (old link revoked) and cancel work.

**Client experience**

- [ ] Feedback is hidden before the trip ends and shown after.
- [ ] The email button opens the standalone feedback page with no code; an open travel pack also shows the Feedback section after the trip ends.
- [ ] After pack expiry, the feedback link still works; the pack's documents stay locked.
- [ ] Invalid, revoked and expired links show the expired state.
- [ ] Rating is required (1–5); the review and private note are optional; consent is unchecked by default.
- [ ] Double submission creates one response; corrections keep history.
- [ ] Group travellers can't see each other's responses.
- [ ] The confirmation shows the rating.
- [ ] Desktop, tablet and phone; Classic, Editorial and Immersive packs unchanged.

**CMS and website**

- [ ] Responses link to the right client and trip; filters and whole-row links work.
- [ ] Ratings at or below the threshold are flagged; follow-up notes and history work.
- [ ] Dashboard and Overview numbers match the database; response rate uses unique recipients.
- [ ] Private feedback never appears publicly.
- [ ] Reviews without consent can't be published, and Editors can't publish.
- [ ] Approval publishes the right text, rating and display name.
- [ ] Unpublish and withdrawal remove the review after the next publication.
- [ ] The existing reviews are intact.

**Infrastructure and regression**

- [ ] Emails reach the test recipient; failures are recorded and retried without duplicates.
- [ ] Proposal and pack workflows, verification and link expiry are unchanged.
- [ ] Only the TWE API, worker, CMS and website deploy.

## 14. Implementation notes

What shipped, and where it differs from the plan above.

- **Migration `046_post_trip_feedback.sql`** is additive. It must run on staging
  (and later production) before the API and worker that use it. Existing reviews,
  plans and clients are not touched.
- **Off by default.** The routes are mounted only when `TWE_FEEDBACK_ENABLED=true`
  and `TWE_FEEDBACK_LINK_SECRET` is valid (see [env.md](env.md)). Automatic requests
  also need the in-app switch, and only trips ending after it was switched on are
  included. Earlier trips can be asked manually from the travel plan.
- **Emails use the standalone link.** Request and reminder emails always link to
  `/feedback#t=…` on the website, which works with no access code. The pack also
  shows a Feedback section once the trip has ended, for travellers who open it.
- **Pack delivery works in production** from TWE 1.1.1 (owner decision, 30 December
  2026). Feedback recipients come from accepted proposal participants, pack
  recipients and standalone requests (D2).
- **Reviews publish on their own.** Approving, removing or featuring a review
  publishes the live Home page with only its reviews changed. Other unpublished
  website drafts stay unpublished. Reviews are managed in Feedback & Reviews; the
  Home page editor no longer edits them.
- **Corrections and withdrawals need staff action.** A changed answer to a live
  review goes back to *Awaiting approval* while the site keeps the approved text.
  If the traveller withdraws consent, the item asks staff to remove it, and it
  appears in the *Awaiting approval* view until they do.
- **Staff emails** go to the chosen alert recipients, or to Owners and Superadmins
  when none are chosen. They follow the existing routing rules, so staging sends
  them to the test mailbox.
- **Hosted CMS fix.** The proposal, travel pack and verification email templates
  returned "not found" in the hosted CMS because the proxy did not allow their
  addresses. They now open, alongside the new feedback templates.
- **Tests.** API unit tests, an isolated PostgreSQL drill under the runtime role
  (scheduling, submission, idempotency, corrections, withdrawal, reviews-only
  publication), the shared form, the website client and headers, and the CMS demo
  permissions (Editors can't change settings or publish).

### Staging rollout

1. Run migration 046 on staging.
2. Add `TWE_FEEDBACK_LINK_SECRET` (a new value) and `TWE_FEEDBACK_ENABLED=true` to
   the staging API and notification worker, then deploy the merged commit.
3. Sign in as Owner, open Feedback & Reviews → Settings, choose alert recipients
   and switch automatic requests on.
4. Work through the acceptance checklist above with test recipients only.
5. Production waits for the final audit, CI and staging acceptance (D13).

