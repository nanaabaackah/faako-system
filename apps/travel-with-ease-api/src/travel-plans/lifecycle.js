import { TravelPlanError } from "./schema.js";

// Where a trip is in its life, derived rather than stored, so it can never
// disagree with the dates. The document status (draft … delivered) is separate
// and unchanged. A trip counts as finished at the start of the day after its
// end date, UTC (Ghana time): the same boundary feedback and the travel pack
// link use, so the three never disagree.

export const TRIP_LIFECYCLES = Object.freeze(["planning", "upcoming", "in_progress", "awaiting_closeout", "completed", "cancelled", "archived"]);
export const DEFAULT_AUTO_COMPLETE_DAYS = 14;
// After an Owner reopens a trip, automatic completion waits this long.
export const REOPEN_HOLD_DAYS = 30;

const DAY_MS = 86_400_000;

export const tripFinishedAtSql = (p = "p") => `((${p}.end_date + 1)::timestamp AT TIME ZONE 'UTC')`;
const todaySql = "(now() AT TIME ZONE 'UTC')::date";

// A trip is a pack that was approved or delivered, or an accepted proposal
// that never became a pack (the same rule feedback uses). A proposal started
// after its pack follows the pack, so the trip is not counted twice.
export const confirmedTripSql = (p = "p") =>
  `((${p}.stage='pack' AND ${p}.status IN ('approved','delivered')) OR (${p}.stage='proposal' AND ${p}.status='accepted' AND ${p}.related_pack_id IS NULL))`;

export const tripLifecycleSql = (p = "p") => `(CASE
  WHEN ${p}.archived_at IS NOT NULL OR ${p}.status='archived' THEN 'archived'
  WHEN ${p}.cancelled_at IS NOT NULL THEN 'cancelled'
  WHEN ${p}.completed_at IS NOT NULL THEN 'completed'
  WHEN NOT ${confirmedTripSql(p)} THEN 'planning'
  WHEN now() >= ${tripFinishedAtSql(p)} THEN 'awaiting_closeout'
  WHEN ${todaySql} >= ${p}.start_date THEN 'in_progress'
  ELSE 'upcoming' END)`;

// The Owner's setting for this database's environment, or the default.
export const autoCompleteDaysSql = (organisationParam = "$1") => `COALESCE((SELECT s.auto_complete_days FROM twe.trip_closeout_settings s
  JOIN twe.environment_identity i ON i.singleton AND i.organisation_id=s.organisation_id AND i.environment=s.environment
  WHERE s.organisation_id=${organisationParam}), ${DEFAULT_AUTO_COMPLETE_DAYS})`;

export const autoCompleteAtSql = (p = "p", days = autoCompleteDaysSql()) =>
  `GREATEST(${tripFinishedAtSql(p)} + make_interval(days => ${days}), COALESCE(${p}.auto_complete_not_before, '-infinity'::timestamptz))`;

// Past the automatic completion date and still open: something blocks it, it
// is held after a reopen that has now passed, or automatic completion is off.
export const tripOverdueSql = (p = "p", days = autoCompleteDaysSql()) =>
  `(${tripLifecycleSql(p)}='awaiting_closeout' AND now() >= ${autoCompleteAtSql(p, days)})`;

// Columns added to plan list and detail rows.
export const lifecycleColumns = (p = "p", days = autoCompleteDaysSql()) => `${tripLifecycleSql(p)} AS lifecycle,
  ${tripOverdueSql(p, days)} AS closeout_overdue,
  CASE WHEN ${confirmedTripSql(p)} AND ${p}.completed_at IS NULL AND ${p}.cancelled_at IS NULL THEN ${autoCompleteAtSql(p, days)} END AS auto_complete_at,
  ${p}.completed_at,${p}.completion_method,${p}.cancelled_at`;

const finishedAt = endDate => Date.parse(endDate + "T00:00:00Z") + DAY_MS;

export function confirmedTrip(plan) {
  return (plan.stage === "pack" && ["approved", "delivered"].includes(plan.status))
    || (plan.stage === "proposal" && plan.status === "accepted" && !plan.related_pack_id);
}

// The same rules in JavaScript, for checks that already hold the plan row.
export function tripLifecycle(plan, now = Date.now()) {
  if (plan.archived_at || plan.status === "archived") return "archived";
  if (plan.cancelled_at) return "cancelled";
  if (plan.completed_at) return "completed";
  if (!confirmedTrip(plan)) return "planning";
  if (now >= finishedAt(plan.end_date)) return "awaiting_closeout";
  if (now >= Date.parse(plan.start_date + "T00:00:00Z")) return "in_progress";
  return "upcoming";
}

export function autoCompleteAt(plan, days = DEFAULT_AUTO_COMPLETE_DAYS) {
  const held = plan.auto_complete_not_before ? new Date(plan.auto_complete_not_before).getTime() : -Infinity;
  return Math.max(finishedAt(plan.end_date) + days * DAY_MS, held);
}

export const tripFinished = (plan, now = Date.now()) => now >= finishedAt(plan.end_date);

// A completed trip is read-only apart from notes, payment resolution, feedback
// and link management. Call inside the transaction that holds the plan lock.
export async function assertTripOpen(client, organisationId, planId) {
  const { rows } = await client.query("SELECT completed_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2", [organisationId, planId]);
  if (rows[0]?.completed_at) throw new TravelPlanError(409, "conflict", "This trip is completed. Reopen it to make changes.");
}
