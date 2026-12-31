# Trip lifecycle, closeout and automatic completion

Status: built on `feat/twe-trip-lifecycle` (PR #448, 31 Dec 2026). Not yet
accepted on staging or released. Staff instructions are in the
[editing guide](./client-cms-guide.md#closing-out-a-trip).

## What it does

Every confirmed trip now has a lifecycle that staff can see, and a closeout
step that marks it finished.

- **Confirmed trip:** an approved or delivered travel pack, or an accepted
  group proposal that has no travel pack. Anything else is still *planning*.
- **Lifecycle** is worked out from the dates each time, never stored, so it
  can't disagree with them. In order of precedence: archived, cancelled,
  completed, planning, awaiting closeout (from the start of the day after the
  end date, UTC, the same boundary feedback and pack links use), travelling
  (from the start date), upcoming.
- The document status (draft … delivered) is unchanged and separate.

## Closeout checklist

Worked out from live records each time the checklist opens.

| Item | Severity | Open when |
|---|---|---|
| Client credit resolved | Blocks | The client paid more than the planning fee |
| Travel plan update finished | Blocks | An update is in draft or waiting for review |
| Group proposal update finished | Blocks | A proposal linked to this pack is still open |
| Travel pack emails sent | Blocks | A pack email is still sending |
| Planning fee paid | Warns | Part of the fee is unpaid |
| Traveller feedback received | Warns | A feedback request has no answer |
| Reviews approved or declined | Warns | A review waits for approval |
| Feedback follow-ups resolved | Warns | A reply is marked for follow-up |
| Enquiry corrections decided | Warns | A correction to the source enquiry waits |

Warnings never stop completion. A blocking item stops it until it is resolved
or an Owner or Superadmin overrides it with a written reason. Cancelling checks
only credit and pack emails.

## Who can do what

| Action | Who | Needs |
|---|---|---|
| See the checklist and history | Anyone with plan access | — |
| Complete | Owner, Superadmin | An optional note; a reason if the trip hasn't ended; a reason per overridden blocking item. Refused before the start date (cancel instead) |
| Reopen | Owner, Superadmin | A reason. Automatic completion then waits 30 days |
| Cancel | Owner, Superadmin | A reason; overrides only for credit or pack emails. A completed trip must be reopened first. Pending feedback requests stop |
| Restore | Owner, Superadmin | A reason |
| Closeout settings | Owner, Superadmin | — |

Every action is versioned (a stale screen gets "Reload before continuing"),
keyed so a repeated click is answered once, recorded as a closeout event and
audited (`travel_plan.trip_completed`, `…_reopened`, `…_cancelled`,
`…_restored`, `travel_plan.closeout_overridden`,
`travel_plan.closeout_settings_updated`). Audit records hold no free text.

The older feedback route `POST /api/agent/feedback/plans/:id/cancelled` still
works, but now needs a reason and goes through the same cancel and restore.

### After completion

Allowed: notes, payments, refunds and credit, recording a late planning-fee
payment, feedback actions, and resending or revoking pack links.

Refused with "This trip is completed. Reopen it to make changes.": content
edits, updates, approvals, conversion, roster changes, sending a proposal,
attachments, the group-trip switch and fee terms.

## Automatic completion

A trip completes on its own when it has been awaiting closeout for the
configured number of days (default 14, Owner-editable from 1 to 90) and
nothing blocks it. Warnings don't stop it.

- **Switch:** `TWE_TRIP_AUTOCOMPLETE_ENABLED=true`, per environment, on the
  notification worker and the API (the API only reports it in the CMS). Unset,
  the worker counts once a day and logs counts only.
- **When:** the worker checks hourly while switched on. A run record allows one
  real run per environment per UTC day; a second worker waits and then skips.
- **How much:** up to 200 overdue trips per run, oldest end date first. Each is
  locked and re-checked before it changes; one failure doesn't stop the rest.
- **Recorded as:** method "automatic", no person, a closeout event and an audit
  record with no actor.
- **Held:** a trip reopened in the last 30 days, or cancelled, or archived, is
  never touched.
- **Owner summary:** when a run completes or finds blocked trips, each active
  Owner gets one email listing references only (at most 50 of each, then "and N
  more") with a link to Trips › Awaiting closeout. Outside production it goes to
  the test mailbox with a `[STAGING]` subject. Superadmins don't receive it.
- **Logs:** `trip_autocomplete.run` with counts; no names, emails or amounts.

## Database

| Migration | Adds |
|---|---|
| `053_trip_lifecycle.sql` | Completion and cancellation reason columns on `travel_plans`, the append-only `travel_plan_closeout_events` table, `trip_closeout_settings`, and the updated history guard and plan anonymisation |
| `054_trip_autocomplete.sql` | `trip_autocomplete_runs` (one row per day) and the `trip_closeout_digests` email queue |

Both are additive. Run them in order on each environment before deploying the
API and worker that use them.

## Rollout

1. **Staging:** deploy migrations 053 and 054, then the API and worker. Leave
   the switch unset. Check the worker logs a daily count
   (`trip_autocomplete.run` with `dryRun: true`) and that the count is what
   you'd expect: every finished trip from before this release shows as overdue
   at first.
2. **Staging acceptance:** run the manual test in PR #448 with synthetic plans.
3. **Close out the backlog by hand** if you want: complete or cancel old
   trips in Trips › Closeout overdue, so the first automatic run is small.
4. **Choose the days** in Closeout settings for each environment.
5. **Switch on staging** (`TWE_TRIP_AUTOCOMPLETE_ENABLED=true` on the worker and
   API), wait for the next run, and check the summary in the test mailbox and
   the completed trips.
6. **Production:** release, leave the switch unset for at least one day to see
   the count, then switch it on.

Rollback: unset the switch to stop automatic completion at the next run.
Trips already completed stay completed; reopen any by hand. The migrations stay;
older code ignores the new columns and tables.

## Retention

Completion does not change retention. Plans are still anonymised 12 months
after the end date. Anonymising now also clears the completion note and
cancellation reason, and replaces closeout event reasons and override reasons
with "Removed". See [data-retention.md](./data-retention.md).

## Known limits

- Blocked trips repeat in each daily summary until resolved.
- More than 200 overdue blocked trips would hold the oldest 200 slots; resolve
  or override them to let newer trips through.
- Pack and proposal send buttons still show on a completed trip; the server
  refuses them with the reopen message.
