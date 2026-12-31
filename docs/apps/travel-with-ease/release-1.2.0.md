# TWE 1.2.0 release plan

Date: 31 December 2026. Status: release candidate, not yet in production.
Production runs TWE 1.1.2 (tag `twe-v1.1.2`, `fc9910915`) on migration 052.
The owner chose 1.2.0 for this release on 31 December 2026; AI-assisted
planning and proposal negotiation will take a later number.

## What 1.2.0 contains

**Trip lifecycle, closeout and automatic completion** (#448, merged to develop
as `c805048b8`). Full rules, settings and rollout:
[trip-lifecycle-closeout.md](./trip-lifecycle-closeout.md).

- Confirmed trips show Upcoming, Travelling, Awaiting closeout, Completed or
  Cancelled, worked out from their dates.
- A closeout checklist on each trip. Credit owed, an unfinished update, an open
  linked proposal and pack emails still sending block completion; the rest only
  warn.
- Owner and Superadmin can complete, reopen, cancel and restore a trip, with a
  reason where needed. Other staff see the checklist read-only. A completed
  trip is read-only apart from notes, payments, refunds, feedback and pack links.
- Cancelling now needs a reason and moved from the Feedback panel to the Trip
  closeout panel.
- The CMS gets a Trips tab, Closeout settings, a dashboard "Awaiting closeout"
  card and a "Trips to close out" list.
- Optional daily automatic completion, off until
  `TWE_TRIP_AUTOCOMPLETE_ENABLED` is set. Each active Owner (not Superadmins,
  owner decision 31 December 2026) gets one summary by trip reference.

No new dependencies and no permission changes. Shared packages are unchanged.

## Database migrations

Production applies **053 and 054** in order. The API's Railway pre-deploy step
(`db:deploy`) runs them before the new API starts. Both are additive. Staging
applied both on 31 December 2026 when #448 deployed.

- `053_trip_lifecycle.sql`: completion and cancellation columns on
  `travel_plans`, `travel_plan_closeout_events`, `trip_closeout_settings`, and
  the updated history guard and plan anonymisation.
- `054_trip_autocomplete.sql`: `trip_autocomplete_runs` and the
  `trip_closeout_digests` Owner summary queue.

Before merging, the owner confirms a production database backup point.

## Production configuration

Nothing new is required. Leave `TWE_TRIP_AUTOCOMPLETE_ENABLED` unset on
production for this release: the worker then only counts overdue trips once a
day. The Owner summary uses the email sender production already has.

## Promotion gates

1. Staging acceptance by the owner, using the manual test in #448 with
   synthetic plans:
   - complete, reopen, cancel and restore on synthetic trips;
   - a blocking item and its override;
   - the read-only view as an Editor;
   - the Trips tab, Closeout settings and dashboard card, including at phone
     width.
2. Optionally on staging: set the days, switch automatic completion on, and see
   one Owner summary in the test mailbox.
3. All required checks pass on this pull request's exact head.
4. Production backup point confirmed.
5. The owner approves the merge.

## After merging (verification)

- The API deployment finishes, with `db:deploy` reporting migrations 053 and
  054. `/readyz` is healthy.
- The API and the CMS report 1.2.0. The website's `/twe-version.json` changes
  with its next publication.
- The notification worker logs one `trip_autocomplete.run` with `dryRun: true`
  (counts only).
- In the production CMS: the dashboard loads with the "Awaiting closeout" card,
  and Travel Plans › Trips lists trips. Change nothing on real trips as a test.
- No public page changes.
- Tag `twe-v1.2.0` on the merge commit.

## Later, owner's choice

Close out the backlog by hand if wanted, set the days in Closeout settings,
then set `TWE_TRIP_AUTOCOMPLETE_ENABLED=true` on the production worker and API.
Every finished trip from before 1.2.0 counts as overdue at first.

## Rollback

- **Code first:** revert the release merge on main.
- **Schema:** migrations stay. 1.1.2 does not read the new tables, and the new
  `travel_plans` columns are nullable, so 1.1.2 ignores them.
- Completions, cancellations and closeout history recorded in 1.2.0 stay in
  the database and reappear when 1.2.0 is redeployed. Trips cancelled in 1.2.0
  still show as cancelled to 1.1.2's feedback panel.
- Two old actions stop working after a rollback, without changing any data:
  1.1.2's "Restore trip" fails for a trip cancelled with a reason in 1.2.0
  (the database keeps the reason only while the trip is cancelled), and its
  "Mark trip cancelled" fails for a trip completed in 1.2.0. Redeploy 1.2.0 to
  use them.
- If automatic completion was switched on, unset it first.
