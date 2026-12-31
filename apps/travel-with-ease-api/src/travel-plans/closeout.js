import { transaction } from "../db/database.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanPayments } from "./payments.js";
import { TravelPlanError } from "./schema.js";
import { autoCompleteDaysSql, lifecycleColumns } from "./lifecycle.js";

// What still needs doing before a trip is closed out, worked out from the live
// records each time. Blocking items stop completion (an Owner may override
// one with a written reason); warnings never do. Item keys are stable: the
// complete and cancel routes name them in overrides.
export const CLOSEOUT_ITEMS = Object.freeze({
  credit: { severity: "blocking", target: "payments", label: "Client credit resolved" },
  amendment: { severity: "blocking", target: "update", label: "Travel plan update finished" },
  linked_proposal: { severity: "blocking", target: "linked_proposal", label: "Group proposal update finished" },
  pack_delivery: { severity: "blocking", target: "delivery", label: "Travel pack emails sent" },
  balance: { severity: "warning", target: "payments", label: "Planning fee paid" },
  feedback: { severity: "warning", target: "feedback", label: "Traveller feedback received" },
  review: { severity: "warning", target: "feedback", label: "Reviews approved or declined" },
  follow_up: { severity: "warning", target: "feedback", label: "Feedback follow-ups resolved" },
  enquiry_correction: { severity: "warning", target: "enquiry", label: "Enquiry corrections decided" },
});
export const BLOCKING_ITEMS = Object.freeze(Object.keys(CLOSEOUT_ITEMS).filter(key => CLOSEOUT_ITEMS[key].severity === "blocking"));

const plural = (count, one, many = one + "s") => `${count} ${count === 1 ? one : many}`;
const staffName = alias => `coalesce(nullif(trim(coalesce(${alias}.preferred_name,${alias}.first_name,'')||' '||coalesce(${alias}.last_name,'')),''),'Staff member')`;

function item(key, open, detail, extra = {}) {
  const definition = CLOSEOUT_ITEMS[key];
  return { item: key, state: open ? definition.severity : "ok", label: definition.label, target: definition.target, detail, ...extra };
}

export class TripCloseout {
  constructor(pool, organisationId, environment) {
    if (!["development", "test", "staging", "production"].includes(environment)) throw new Error("Closeout requires an explicit environment.");
    Object.assign(this, { pool, organisationId, environment });
  }

  // The plan row with its lifecycle. Callers that change the plan pass a row lock.
  async plan(client, reference, lock = "") {
    const { rows } = await client.query(`SELECT p.id,p.reference,p.stage,p.status,p.title,p.version,p.source_enquiry_id,p.related_pack_id,p.applied_proposal_id,
      p.amendment_status,p.archived_at,p.anonymised_at,p.start_date::text AS start_date,p.end_date::text AS end_date,
      ${lifecycleColumns("p")},p.completed_by,p.completion_note,p.cancelled_by,p.cancellation_reason,p.auto_complete_not_before,
      ${autoCompleteDaysSql()} AS auto_complete_days
      FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.reference=$2 AND p.archived_at IS NULL ${lock}`, [this.organisationId, reference]);
    if (!rows[0]) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
    return rows[0];
  }

  // Each item in a fixed order. Read-only; amounts are for staff screens and
  // are never logged.
  async evaluate(client, plan) {
    const items = [];
    const values = [this.organisationId, plan.id];
    if (plan.stage === "pack") {
      const { summary } = await new TravelPlanPayments(this.pool, this.organisationId).state(client, plan.id);
      const money = { currency: summary.currency };
      if (summary.status === "not_configured") {
        items.push(item("credit", false, "No planning fee was set."), item("balance", false, "No planning fee was set."));
      } else {
        items.push(item("credit", summary.overpaidMinor > 0, summary.overpaidMinor > 0 ? "The client paid more than the planning fee. Refund it or agree how the credit is used." : "No credit is owed to the client.", { ...money, amountMinor: summary.overpaidMinor }));
        items.push(item("balance", summary.balanceMinor > 0, summary.balanceMinor > 0 ? "Part of the planning fee is still unpaid. This does not stop completion." : "The planning fee is paid.", { ...money, amountMinor: summary.balanceMinor }));
      }
    } else {
      items.push(item("credit", false, "Planning fees are tracked on the travel pack."), item("balance", false, "Planning fees are tracked on the travel pack."));
    }
    const amendmentOpen = ["draft", "ready_for_review"].includes(plan.amendment_status);
    items.push(item("amendment", amendmentOpen, amendmentOpen
      ? (plan.amendment_status === "draft" ? "An update to this plan is still a draft. Publish or discard it." : "An update to this plan is waiting for review.")
      : "No update is in progress."));

    // A group proposal started after this pack and not yet applied to it.
    const linked = plan.stage === "pack" ? (await client.query(`SELECT q.reference FROM twe.travel_plans q
      WHERE q.organisation_id=$1 AND q.related_pack_id=$2 AND q.archived_at IS NULL AND q.cancelled_at IS NULL
        AND (q.amendment_status IS NOT NULL OR q.status IN ('draft','ready_for_review','approved','sent','viewed')
          OR (q.status='accepted' AND q.id IS DISTINCT FROM $3::uuid))
      ORDER BY q.created_at DESC LIMIT 1`, [...values, plan.applied_proposal_id])).rows[0] : null;
    items.push(item("linked_proposal", Boolean(linked), linked ? `Group proposal ${linked.reference} is still open. Finish or close it first.` : "No group proposal update is open.", linked ? { reference: linked.reference } : {}));

    const deliveries = (await client.query(`SELECT count(*)::int AS count FROM twe.travel_pack_shares
      WHERE organisation_id=$1 AND plan_id=$2 AND environment=$3 AND revoked_at IS NULL AND delivery_status IN ('pending','processing')`, [...values, this.environment])).rows[0].count;
    items.push(item("pack_delivery", deliveries > 0, deliveries ? `${plural(deliveries, "travel pack email")} still sending. Wait for ${deliveries === 1 ? "it" : "them"} to finish.` : "No travel pack emails are waiting to send.", { count: deliveries }));

    const feedback = (await client.query(`SELECT count(*) FILTER (WHERE r.status IN ('scheduled','sent','expired'))::int AS unanswered,
        count(*) FILTER (WHERE r.status<>'cancelled')::int AS total,
        count(*) FILTER (WHERE pub.status='awaiting_approval')::int AS reviews,
        count(*) FILTER (WHERE fu.status='follow_up')::int AS follow_ups
      FROM twe.feedback_requests r
      LEFT JOIN twe.review_publications pub ON pub.organisation_id=r.organisation_id AND pub.environment=r.environment AND pub.request_id=r.id
      LEFT JOIN LATERAL (SELECT f.status FROM twe.feedback_followups f WHERE f.organisation_id=r.organisation_id AND f.request_id=r.id AND f.status<>'note'
        ORDER BY f.created_at DESC LIMIT 1) fu ON true
      WHERE r.organisation_id=$1 AND r.plan_id=$2 AND r.environment=$3`, [...values, this.environment])).rows[0];
    items.push(item("feedback", feedback.unanswered > 0, feedback.total === 0 ? "No feedback was requested for this trip."
      : feedback.unanswered ? `${feedback.unanswered} of ${plural(feedback.total, "traveller")} have not answered yet.` : "Every traveller asked has answered.",
    { count: feedback.unanswered, total: feedback.total }));
    items.push(item("review", feedback.reviews > 0, feedback.reviews ? `${plural(feedback.reviews, "review")} waiting for approval.` : "No reviews are waiting.", { count: feedback.reviews }));
    items.push(item("follow_up", feedback.follow_ups > 0, feedback.follow_ups ? `${plural(feedback.follow_ups, "feedback reply", "feedback replies")} marked for follow-up.` : "No follow-ups are open.", { count: feedback.follow_ups }));

    const corrections = plan.source_enquiry_id ? (await client.query("SELECT count(*)::int AS count FROM twe.enquiry_correction_requests WHERE organisation_id=$1 AND enquiry_id=$2 AND status='pending'",
      [this.organisationId, plan.source_enquiry_id])).rows[0].count : 0;
    items.push(item("enquiry_correction", corrections > 0, corrections ? "A correction to the source enquiry is waiting for a decision." : "No enquiry corrections are waiting.", { count: corrections }));

    const order = Object.keys(CLOSEOUT_ITEMS);
    return items.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  }

  async events(client, planId) {
    const { rows } = await client.query(`SELECT e.id,e.event,e.method,e.reason,e.note,e.overrides,e.created_at,
        CASE WHEN e.actor_id IS NULL THEN NULL ELSE ${staffName("sp")} END AS actor_name
      FROM twe.travel_plan_closeout_events e LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=e.organisation_id AND sp.user_id=e.actor_id
      WHERE e.organisation_id=$1 AND e.plan_id=$2 ORDER BY e.created_at DESC,e.id LIMIT 50`, [this.organisationId, planId]);
    return rows.map(row => ({ id: row.id, event: row.event, method: row.method, actorName: row.actor_name, reason: row.reason, note: row.note,
      overrides: row.overrides || [], createdAt: row.created_at }));
  }

  async staffName(client, staffId) {
    if (!staffId) return null;
    const { rows } = await client.query(`SELECT ${staffName("sp")} AS name FROM twe.staff_users u LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=u.organisation_id AND sp.user_id=u.id
      WHERE u.organisation_id=$1 AND u.id=$2`, [this.organisationId, staffId]);
    return rows[0]?.name || "Staff member";
  }

  view(plan, items, events, names, actor) {
    const blocking = items.filter(entry => entry.state === "blocking").length;
    return {
      reference: plan.reference, lifecycle: plan.lifecycle, overdue: Boolean(plan.closeout_overdue),
      autoCompleteAt: plan.auto_complete_at, autoCompleteDays: plan.auto_complete_days,
      completion: plan.completed_at ? { at: plan.completed_at, method: plan.completion_method, by: names.completed, note: plan.completion_note } : null,
      cancellation: plan.cancelled_at ? { at: plan.cancelled_at, by: names.cancelled, reason: plan.cancellation_reason } : null,
      items, blocking, warnings: items.filter(entry => entry.state === "warning").length,
      // Owner and Superadmin decide; everyone else with plan access sees the list.
      canManage: hasPermission(actor, "plans.approve", this.organisationId),
      events,
    };
  }

  async checklist(reference, actor) {
    return transaction(this.pool, async client => {
      const plan = await this.plan(client, reference);
      const items = await this.evaluate(client, plan);
      const events = await this.events(client, plan.id);
      const names = { completed: await this.staffName(client, plan.completed_by), cancelled: await this.staffName(client, plan.cancelled_by) };
      return this.view(plan, items, events, names, actor);
    });
  }
}
