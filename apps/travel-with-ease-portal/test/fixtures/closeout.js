import { CANCEL_BLOCKING_ITEMS, CLOSEOUT_ITEMS, cancelTripSchema, closeoutSettingsSchema, completeTripSchema, reopenTripSchema, restoreTripSchema } from "../../../travel-with-ease-api/src/travel-plans/closeout.js";
import { DEFAULT_AUTO_COMPLETE_DAYS, REOPEN_HOLD_DAYS, autoCompleteAt, confirmedTrip, tripLifecycle } from "../../../travel-with-ease-api/src/travel-plans/lifecycle.js";

// Trip closeout for the local demo, in memory, using the API's own schemas and
// lifecycle rules. Each plan may carry `demoCloseout` (item key → open count)
// for checklist items the demo has no other record of.
const schemas = { complete: completeTripSchema, reopen: reopenTripSchema, cancel: cancelTripSchema, restore: restoreTripSchema };
const DAY = 86_400_000;
const text = {
  credit: ["The client paid more than the planning fee. Refund it or agree how the credit is used.", "No credit is owed to the client."],
  amendment: ["An update to this travel plan isn't finished. Publish or discard it first.", "No update is in progress."],
  linked_proposal: ["A group proposal update is still open. Finish or close it first.", "No group proposal update is open."],
  pack_delivery: ["1 travel pack email still sending. Wait for it to finish.", "No travel pack emails are waiting to send."],
  balance: ["Part of the planning fee is still unpaid. This does not stop completion.", "The planning fee is paid."],
  feedback: ["1 of 2 travellers hasn't answered the feedback request.", "Every traveller answered."],
  review: ["1 review waiting for approval.", "No reviews are waiting."],
  follow_up: ["1 feedback reply marked for follow-up.", "No follow-ups are open."],
  enquiry_correction: ["A correction to the source enquiry is waiting for a decision.", "No enquiry corrections are waiting."],
};

export function createCloseoutFixture({ session, fail, copy, plans, payments }) {
  let settings = { autoCompleteDays: DEFAULT_AUTO_COMPLETE_DAYS, version: 0, updatedAt: null };
  const events = new Map();
  const used = new Map();
  const actor = () => session.user.displayName || "Demo Owner";
  const manager = () => session.user.permissions.includes("plans.approve");
  const invalid = error => fail(400, error.issues?.[0]?.message || "Check the details and try again.");

  // List, summary and record fields the API adds (lifecycleColumns).
  const decorate = plan => {
    const lifecycle = tripLifecycle(plan);
    const open = confirmedTrip(plan) && !plan.completed_at && !plan.cancelled_at;
    const at = open ? autoCompleteAt(plan, settings.autoCompleteDays) : null;
    return { ...plan, lifecycle, closeout_overdue: lifecycle === "awaiting_closeout" && Date.now() >= at,
      auto_complete_at: at === null ? null : new Date(at).toISOString(), completed_at: plan.completed_at ?? null,
      completion_method: plan.completion_method ?? null, cancelled_at: plan.cancelled_at ?? null };
  };
  const items = plan => Object.entries(CLOSEOUT_ITEMS).map(([key, definition]) => {
    const open = key === "credit" ? payments.credit().some(entry => entry.reference === plan.reference) : Boolean(plan.demoCloseout?.[key]);
    return { item: key, state: open ? definition.severity : "ok", label: definition.label, target: definition.target, detail: text[key][open ? 0 : 1] };
  });
  const view = plan => {
    const record = decorate(plan), list = items(plan);
    return copy({
      reference: plan.reference, stage: plan.stage, version: plan.version, lifecycle: record.lifecycle, overdue: record.closeout_overdue,
      autoCompleteAt: record.auto_complete_at, autoCompleteDays: settings.autoCompleteDays,
      completion: plan.completed_at ? { at: plan.completed_at, method: plan.completion_method, by: plan.completion_method === "auto" ? null : plan.completed_by_name, note: plan.completion_note ?? null } : null,
      cancellation: plan.cancelled_at ? { at: plan.cancelled_at, by: plan.cancelled_by_name || "Demo Owner", reason: plan.cancellation_reason || "Cancelled before this demo" } : null,
      items: list, blocking: list.filter(item => item.state === "blocking").length, warnings: list.filter(item => item.state === "warning").length,
      canManage: manager(), events: events.get(plan.id) || [], automaticCompletion: false,
    });
  };
  const assertClear = (plan, keys, overrides) => {
    const blocking = items(plan).filter(item => item.state === "blocking" && keys.includes(item.item));
    if (overrides.some(entry => !blocking.some(item => item.item === entry.item))) fail(409, "The checklist changed. Reload it before overriding.");
    const missing = blocking.filter(item => !overrides.some(entry => entry.item === item.item));
    if (missing.length) fail(409, `Resolve these first, or override each with a reason: ${missing.map(item => item.label).join(", ")}.`);
  };
  const act = (reference, action, json) => {
    const plan = plans.get(reference) || fail(404, "Travel plan not found.");
    if (!manager()) fail(403, "Only an Owner or Superadmin can do this.");
    let input;
    try { input = schemas[action].parse(json); } catch (error) { if (Array.isArray(error?.issues)) invalid(error); throw error; }
    const event = { complete: "trip_completed", reopen: "trip_reopened", cancel: "trip_cancelled", restore: "trip_restored" }[action];
    const prior = used.get(plan.id + ":" + input.idempotencyKey);
    if (prior) {
      if (prior.event !== event || JSON.stringify(prior.input) !== JSON.stringify({ ...input, expectedVersion: undefined, idempotencyKey: undefined })) fail(409, "This request key was already used for a different change.");
      return { ...view(plan), replayed: true };
    }
    if (plan.version !== input.expectedVersion) fail(409, "This travel plan changed. Reload before continuing.");
    const lifecycle = tripLifecycle(plan), now = new Date().toISOString();
    let reason = input.reason ?? null, note = null;
    if (action === "complete") {
      if (plan.completed_at) fail(409, "This trip is already completed.");
      if (plan.cancelled_at) fail(409, "This trip is cancelled. Restore it first.");
      if (lifecycle === "upcoming") fail(409, "This trip hasn't started yet. If it won't go ahead, cancel it instead.");
      if (!["in_progress", "awaiting_closeout"].includes(lifecycle)) fail(409, "Only an approved or delivered trip can be completed.");
      if (lifecycle === "in_progress" && !input.earlyReason) fail(400, "Say why the trip is being completed before it ends.");
      if (lifecycle !== "in_progress" && input.earlyReason) fail(400, "This trip has finished, so no early completion reason is needed.");
      assertClear(plan, Object.keys(CLOSEOUT_ITEMS), input.overrides);
      Object.assign(plan, { completed_at: now, completion_method: "manual", completed_by_name: actor(), completion_note: input.note ?? null, auto_complete_not_before: null });
      reason = input.earlyReason ?? null; note = input.note ?? null;
    } else if (action === "reopen") {
      if (!plan.completed_at) fail(409, "This trip isn't completed.");
      Object.assign(plan, { completed_at: null, completion_method: null, completed_by_name: null, completion_note: null, auto_complete_not_before: new Date(Date.now() + REOPEN_HOLD_DAYS * DAY).toISOString() });
    } else if (action === "cancel") {
      if (plan.cancelled_at) fail(409, "This trip is already cancelled.");
      if (plan.completed_at) fail(409, "Reopen this trip before cancelling it.");
      if (input.overrides.some(entry => !CANCEL_BLOCKING_ITEMS.includes(entry.item))) fail(409, "Only client credit and travel pack emails can be overridden when cancelling.");
      assertClear(plan, CANCEL_BLOCKING_ITEMS, input.overrides);
      Object.assign(plan, { cancelled_at: now, cancelled_by_name: actor(), cancellation_reason: input.reason });
    } else {
      if (!plan.cancelled_at) fail(409, "This trip isn't cancelled.");
      Object.assign(plan, { cancelled_at: null, cancelled_by_name: null, cancellation_reason: null });
    }
    used.set(plan.id + ":" + input.idempotencyKey, { event, input: { ...input, expectedVersion: undefined, idempotencyKey: undefined } });
    events.set(plan.id, [{ id: crypto.randomUUID(), event, method: "manual", actorName: actor(), reason, note, overrides: input.overrides || [], createdAt: now }, ...(events.get(plan.id) || [])]);
    return { ...view(plan), replayed: false };
  };

  return {
    decorate,
    get(url) {
      if (url.pathname === "/api/agent/travel-plans/closeout-settings") return copy({ ...settings, automaticCompletion: false });
      const match = url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/closeout$/);
      if (!match) return undefined;
      return view(plans.get(match[1]) || fail(404, "Travel plan not found."));
    },
    post(path, json) {
      if (path === "/api/agent/travel-plans/closeout-settings") {
        if (!manager()) fail(403, "Only an Owner or Superadmin can change these settings.");
        let input;
        try { input = closeoutSettingsSchema.parse(json); } catch (error) { if (Array.isArray(error?.issues)) invalid(error); throw error; }
        if (input.expectedVersion !== settings.version) fail(409, "These settings changed. Reload before saving.");
        settings = { autoCompleteDays: input.autoCompleteDays, version: settings.version + 1, updatedAt: new Date().toISOString() };
        return copy({ ...settings, automaticCompletion: false });
      }
      const match = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/(complete|reopen|cancel|restore)$/);
      return match ? act(match[1], match[2], json) : undefined;
    },
  };
}
