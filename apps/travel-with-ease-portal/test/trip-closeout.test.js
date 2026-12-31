import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createWorkspaceFixture } from "./fixtures/workspace.js";
import { closeoutStates, tripFilterQuery, tripLifecycleChip } from "../src/lib/tripLifecycle.js";

const source = name => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const panel = source("components/TripCloseoutPanel.jsx");
const settings = source("components/TripCloseoutSettings.jsx");
const builder = source("components/TravelPlanBuilder.jsx");
const list = source("components/TravelPlans.jsx");
const dashboard = source("components/Dashboard.jsx");
const feedback = source("components/TravelPlanFeedbackPanel.jsx");
const app = source("App.jsx");
const lifecycle = source("lib/tripLifecycle.js");
const base = "/api/agent/travel-plans/";
const finished = "TP-A10000000005", blocked = "TP-A10000000006", travelling = "TP-A10000000007", upcoming = "TP-A10000000008";
const owner = () => createWorkspaceFixture({ role: "owner", closeoutTrips: true });
const act = (api, reference, action, json) => api.post(base + reference + "/" + action, { json: { expectedVersion: 1, idempotencyKey: randomUUID(), ...json } });

test("trip chips and filters use the API lifecycle names", () => {
  assert.equal(tripLifecycleChip({ lifecycle: "planning" }), null, "the plan status already covers planning");
  assert.equal(tripLifecycleChip({ lifecycle: "archived" }), null);
  assert.deepEqual(tripLifecycleChip({ lifecycle: "awaiting_closeout", closeout_overdue: true }), { label: "Closeout overdue", tone: "danger", lifecycle: "awaiting_closeout" });
  assert.equal(tripLifecycleChip({ lifecycle: "in_progress" }).label, "Travelling");
  assert.equal(tripFilterQuery(""), "trips=true");
  assert.equal(tripFilterQuery("completed"), "trips=true&lifecycle=completed");
  assert.equal(tripFilterQuery("overdue"), "trips=true&lifecycle=awaiting_closeout&overdue=true");
  assert.deepEqual(Object.values(closeoutStates).map(state => state.icon), ["TickCircle", "Danger", "InfoCircle"]);
});

test("the demo lists confirmed trips, counts them and puts overdue closeouts first", async () => {
  const api = owner();
  const trips = await api.get(base.slice(0, -1) + "?trips=true");
  assert.deepEqual(trips.items.map(item => item.reference).sort(), [finished, blocked, travelling, upcoming]);
  assert.deepEqual((await api.get(base.slice(0, -1) + "?trips=true&lifecycle=awaiting_closeout&overdue=true")).items.map(item => item.reference), [finished]);
  const counts = (await api.get(base + "summary")).lifecycle;
  assert.deepEqual([counts.upcoming, counts.in_progress, counts.awaiting_closeout, counts.overdue], [1, 1, 2, 1]);
  const attention = await api.get(base + "attention");
  assert.deepEqual(attention.closeout.items.map(item => [item.reference, item.overdue]), [[finished, true], [blocked, false]]);
  assert.equal((await api.get(base + finished)).lifecycle, "awaiting_closeout");
});

test("completing follows the API rules for blocks, overrides, replays and reopening", async () => {
  const api = owner();
  const view = await api.get(base + blocked + "/closeout");
  assert.deepEqual([view.blocking, view.canManage, view.version], [1, true, 1]);
  await assert.rejects(act(api, blocked, "complete", {}), { status: 409, message: /Travel pack emails sent/ });
  await assert.rejects(act(api, blocked, "complete", { overrides: [{ item: "pack_delivery", reason: " " }] }), { status: 400 });
  const key = randomUUID(), json = { expectedVersion: 1, idempotencyKey: key, note: "All done", overrides: [{ item: "pack_delivery", reason: "Sent by WhatsApp instead" }] };
  const done = await api.post(base + blocked + "/complete", { json });
  assert.deepEqual([done.lifecycle, done.completion.method, done.completion.note, done.replayed], ["completed", "manual", "All done", false]);
  assert.equal((await api.post(base + blocked + "/complete", { json })).replayed, true, "the same key replays");
  await assert.rejects(api.post(base + blocked + "/complete", { json: { ...json, note: "Different" } }), { status: 409 });
  await assert.rejects(act(api, blocked, "reopen", {}), { status: 400 }, "reopening needs a reason");
  await assert.rejects(act(api, blocked, "cancel", { reason: "No", overrides: [{ item: "pack_delivery", reason: "Sent" }] }), { status: 409, message: /Reopen/ });
  const reopened = await act(api, blocked, "reopen", { reason: "Client asked for a change" });
  assert.equal(reopened.lifecycle, "awaiting_closeout");
  assert.ok(Date.parse(reopened.autoCompleteAt) > Date.now() + 29 * 86400000, "automatic completion waits 30 days after reopening");
  assert.deepEqual(reopened.events.map(event => event.event), ["trip_reopened", "trip_completed"]);
});

test("early completion needs a reason, upcoming trips are cancelled instead, and cancel needs a reason", async () => {
  const api = owner();
  await assert.rejects(act(api, travelling, "complete", {}), { status: 400, message: /before it ends/ });
  assert.equal((await act(api, travelling, "complete", { earlyReason: "Flew home early" })).lifecycle, "completed");
  await assert.rejects(act(api, finished, "complete", { earlyReason: "Not needed" }), { status: 400 });
  await assert.rejects(act(api, upcoming, "complete", {}), { status: 409, message: /cancel it instead/ });
  await assert.rejects(act(api, upcoming, "cancel", {}), { status: 400 });
  const cancelled = await act(api, upcoming, "cancel", { reason: "Visa refused" });
  assert.deepEqual([cancelled.lifecycle, cancelled.cancellation.reason], ["cancelled", "Visa refused"]);
  assert.equal((await api.get("/api/agent/feedback/plans/a1000000-0000-4000-8000-000000000008")).cancelled, true, "feedback sees the cancellation");
  assert.equal((await act(api, upcoming, "restore", { reason: "Visa approved on appeal" })).lifecycle, "upcoming");
});

test("staff without plan approval see the checklist but cannot act or change settings", async () => {
  const editor = createWorkspaceFixture({ role: "editor", closeoutTrips: true });
  assert.equal((await editor.get(base + finished + "/closeout")).canManage, false);
  await assert.rejects(act(editor, finished, "complete", {}), { status: 403 });
  await assert.rejects(editor.post(base + "closeout-settings", { json: { autoCompleteDays: 7, expectedVersion: 0 } }), { status: 403 });
  const api = owner();
  assert.deepEqual((await api.post(base + "closeout-settings", { json: { autoCompleteDays: 7, expectedVersion: 0 } })).autoCompleteDays, 7);
  await assert.rejects(api.post(base + "closeout-settings", { json: { autoCompleteDays: 9, expectedVersion: 0 } }), { status: 409 });
  await assert.rejects(api.post(base + "closeout-settings", { json: { autoCompleteDays: 91, expectedVersion: 1 } }), { status: 400 });
});

test("the closeout panel labels every state icon and keeps actions to Owner and Superadmin", () => {
  assert.match(panel, /<IconsaxIcon name=\{status\.icon\} role="img" aria-hidden=\{undefined\} aria-label=\{status\.name\}\/>/);
  assert.match(panel, /view\.canManage \? <div className="twe-admin-toolbar trip-closeout__actions">/);
  assert.match(panel, /Only an Owner or Superadmin can complete, reopen or cancel a trip\./);
  assert.match(panel, /Reason to override: \$\{item\.label\}/);
  assert.match(panel, /Why complete it before the trip ends\?/);
  assert.match(panel, /idempotencyKey: form\.key/);
  assert.match(panel, /if \(error\.status === 409\) setRevision/);
  assert.match(settings, /\/api\/agent\/travel-plans\/closeout-settings/);
});

test("a completed trip is read-only in the builder and cancelling moved out of the feedback panel", () => {
  assert.match(builder, /const tripClosed=Boolean\(record\.completed_at\);/);
  assert.match(builder, /const editable = !tripClosed && /);
  assert.match(builder, /const canStartUpdate=!tripClosed&&/);
  assert.match(builder, /const canTurnIntoPlan=!tripClosed&&/);
  assert.match(builder, /record\?\.completed_at \|\| \(record\?\.amendment_status/);
  assert.match(builder, /\{isTrip && <TripCloseoutPanel /);
  assert.doesNotMatch(feedback, /\/cancelled|Mark trip cancelled|ERPConfirmDialog/);
});

test("the list, dashboard and deep link reach trips awaiting closeout", () => {
  assert.match(list, /\["trips", "Trips"\]/);
  assert.match(list, /tripFilterQuery\(tripFilter\)/);
  assert.match(list, /Closeout settings/);
  assert.match(dashboard, /title: "Trips to close out"/);
  assert.match(dashboard, /label="Awaiting closeout"/);
  assert.match(dashboard, /onNavigate\("plans", \{ lifecycle: "awaiting_closeout" \}\)/);
  assert.match(app, /parameters\.get\("lifecycle"\)/);
  assert.match(app, /initialLifecycle=\{destination\.lifecycle\}/);
});

test("closeout screens use Iconsax only and no emoji", () => {
  for (const text of [panel, settings, lifecycle, list, dashboard, builder, feedback]) {
    assert.doesNotMatch(text, /hugeicons|lucide|heroicons/i);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u);
  }
});
