import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
import { travelPlanRoutes } from "../src/travel-plans/routes.js";
import { BLOCKING_ITEMS, CLOSEOUT_ITEMS, TripCloseout } from "../src/travel-plans/closeout.js";
import {
  DEFAULT_AUTO_COMPLETE_DAYS, REOPEN_HOLD_DAYS, TRIP_LIFECYCLES, autoCompleteAt, tripFinished, tripFinishedAtSql, tripLifecycle,
} from "../src/travel-plans/lifecycle.js";

const at = value => Date.parse(value);
const trip = (fields = {}) => ({ stage: "pack", status: "delivered", start_date: "2027-03-10", end_date: "2027-03-14", related_pack_id: null, ...fields });

test("a trip's lifecycle follows its dates, with the day after the end date (UTC) as the finish", () => {
  assert.equal(tripLifecycle(trip(), at("2027-03-09T23:59:59Z")), "upcoming");
  assert.equal(tripLifecycle(trip(), at("2027-03-10T00:00:00Z")), "in_progress");
  assert.equal(tripLifecycle(trip(), at("2027-03-14T23:59:59Z")), "in_progress", "The last day is still the trip");
  assert.equal(tripLifecycle(trip(), at("2027-03-15T00:00:00Z")), "awaiting_closeout");
  assert.equal(tripFinished(trip(), at("2027-03-14T23:59:59Z")), false);
  assert.equal(tripFinished(trip(), at("2027-03-15T00:00:00Z")), true);
});

test("only confirmed trips move past planning, and closed states win in a fixed order", () => {
  const later = at("2027-04-01T00:00:00Z");
  for (const fields of [{ status: "draft" }, { status: "ready_for_review" }, { stage: "proposal", status: "sent" }, { stage: "proposal", status: "declined" },
    { stage: "proposal", status: "expired" }, { stage: "proposal", status: "accepted", related_pack_id: "pack" }]) {
    assert.equal(tripLifecycle(trip(fields), later), "planning", JSON.stringify(fields));
  }
  assert.equal(tripLifecycle(trip({ status: "approved" }), later), "awaiting_closeout");
  assert.equal(tripLifecycle(trip({ stage: "proposal", status: "accepted" }), later), "awaiting_closeout", "An accepted group proposal with no pack is the trip");
  assert.equal(tripLifecycle(trip({ completed_at: "2027-03-20" }), later), "completed");
  assert.equal(tripLifecycle(trip({ cancelled_at: "2027-03-01", completed_at: null }), later), "cancelled");
  assert.equal(tripLifecycle(trip({ archived_at: "2027-03-01", cancelled_at: "2027-03-01" }), later), "archived");
  assert.equal(tripLifecycle(trip({ status: "archived" }), later), "archived");
  assert.deepEqual(TRIP_LIFECYCLES, ["planning", "upcoming", "in_progress", "awaiting_closeout", "completed", "cancelled", "archived"]);
});

test("the finish boundary is the one feedback uses, so the two never disagree", () => {
  const feedback = readFileSync(new URL("../src/feedback/repository.js", import.meta.url), "utf8");
  assert.ok(feedback.includes(`const finishedAt = "${tripFinishedAtSql("p")}";`));
});

test("automatic completion waits the configured days after the finish, or longer after a reopen", () => {
  assert.equal(DEFAULT_AUTO_COMPLETE_DAYS, 14);
  assert.equal(REOPEN_HOLD_DAYS, 30);
  assert.equal(new Date(autoCompleteAt(trip())).toISOString(), "2027-03-29T00:00:00.000Z");
  assert.equal(new Date(autoCompleteAt(trip(), 3)).toISOString(), "2027-03-18T00:00:00.000Z");
  assert.equal(new Date(autoCompleteAt(trip({ auto_complete_not_before: "2027-05-01T00:00:00Z" }))).toISOString(), "2027-05-01T00:00:00.000Z");
  assert.equal(new Date(autoCompleteAt(trip({ auto_complete_not_before: "2027-03-16T00:00:00Z" }))).toISOString(), "2027-03-29T00:00:00.000Z", "An older hold changes nothing");
});

test("credit, an open update, an open group proposal and sending pack emails block; the rest only warn", () => {
  assert.deepEqual(BLOCKING_ITEMS, ["credit", "amendment", "linked_proposal", "pack_delivery"]);
  assert.deepEqual(Object.keys(CLOSEOUT_ITEMS).filter(key => CLOSEOUT_ITEMS[key].severity === "warning"), ["balance", "feedback", "review", "follow_up", "enquiry_correction"]);
  assert.throws(() => new TripCloseout({}, "tenant", ""), /explicit environment/);
});

test("migration 053 is additive and leaves the document status alone", () => {
  const sql = readFileSync(new URL("../db/migrations/053_trip_lifecycle.sql", import.meta.url), "utf8");
  const code = sql.split("\n").filter(line => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(code, /\bDROP\b/i);
  assert.doesNotMatch(code, /ALTER COLUMN|RENAME|TRUNCATE|DELETE FROM/i);
  assert.doesNotMatch(code, /status_check|travel_plans_status/i);
  for (const line of code.match(/ADD COLUMN [^\n]+/g)) assert.doesNotMatch(line, /NOT NULL/, line);
  assert.deepEqual(code.match(/CREATE OR REPLACE FUNCTION twe\.[a-z_]+/g), ["CREATE OR REPLACE FUNCTION twe.reject_history_mutation", "CREATE OR REPLACE FUNCTION twe.retention_redact_plan"]);
  assert.match(code, /CREATE TRIGGER immutable_travel_plan_closeout_events BEFORE UPDATE OR DELETE/);
  // The redefined history guard keeps every table 047 allowed.
  const before = readFileSync(new URL("../db/migrations/047_data_retention.sql", import.meta.url), "utf8").match(/TG_TABLE_NAME IN \(([^)]+)\)/)[1];
  for (const table of before.match(/'[a-z_]+'/g)) assert.ok(code.includes(table), table);
});

test("plan lists filter by lifecycle and overdue, and the closeout checklist is read-only for every plan reader", async (context) => {
  const calls = [];
  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[req.staff.role].includes(permission) ? next() : res.status(403).json({ ok: false }),
    requireMutation: (_req, _res, next) => next(),
  };
  const repository = { pool: {}, organisationId: "tenant", list: async input => { calls.push(input); return []; } };
  const app = express();
  app.use((req, _res, next) => { req.requestId = "lifecycle-test"; req.staff = { id: "actor", organisationId: "tenant", role: "editor" }; next(); });
  app.use("/api/agent/travel-plans", travelPlanRoutes({ repository, auth }));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/agent/travel-plans`;
  assert.equal((await fetch(`${base}?lifecycle=awaiting_closeout&overdue=true`)).status, 200);
  assert.equal((await fetch(`${base}?lifecycle=completed`)).status, 200);
  assert.deepEqual(calls.map(({ lifecycle, overdue }) => [lifecycle, overdue]), [["awaiting_closeout", true], ["completed", false]]);
  assert.equal((await fetch(`${base}?lifecycle=closed`)).status, 400);
  assert.equal((await fetch(`${base}?overdue=yes`)).status, 400);

  const plan = "/api/agent/travel-plans/TP-ABCDEF123456";
  assert.equal(isAllowedPortalApiRoute("GET", plan + "/closeout"), true);
  assert.equal(isAllowedPortalApiRoute("POST", plan + "/closeout"), false);
});

test("completing, reopening, cancelling and restoring are Owner or Superadmin routes behind the portal allowlist", async (context) => {
  let role = "editor";
  const calls = [];
  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[role].includes(permission) ? next() : res.status(403).json({ ok: false }),
    requireMutation: (_req, _res, next) => next(),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "closeout-routes"; req.staff = { id: "actor", organisationId: "tenant", role }; next(); });
  const repository = { pool: {}, organisationId: "tenant" };
  app.use("/api/agent/travel-plans", travelPlanRoutes({ repository, auth }));
  const original = TripCloseout.prototype.complete;
  for (const action of ["complete", "reopen", "cancel", "restore"]) {
    context.mock.method(TripCloseout.prototype, action, async (reference, body) => { calls.push([action, reference, body.idempotencyKey]); return { reference, replayed: body.replay === true }; });
  }
  assert.notEqual(TripCloseout.prototype.complete, original);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); context.after(() => server.close());
  const post = (action, body = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/agent/travel-plans/TP-ABCDEF123456/${action}`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idempotencyKey: "key", ...body }) });
  for (const action of ["complete", "reopen", "cancel", "restore"]) assert.equal((await post(action)).status, 403, "Editor: " + action);
  assert.equal(calls.length, 0);
  for (const next of ["owner", "platform_admin"]) {
    role = next;
    for (const action of ["complete", "reopen", "cancel", "restore"]) assert.equal((await post(action)).status, 201, next + ": " + action);
  }
  assert.equal((await post("complete", { replay: true })).status, 200, "A replay is not a new change");
  assert.equal(calls.length, 9);
  const plan = "/api/agent/travel-plans/TP-ABCDEF123456";
  for (const action of ["complete", "reopen", "cancel", "restore"]) {
    assert.equal(isAllowedPortalApiRoute("POST", `${plan}/${action}`), true);
    assert.equal(isAllowedPortalApiRoute("GET", `${plan}/${action}`), false);
  }
});

test("closeout requests are strict: reasons are required, overrides name blocking items once", async () => {
  const { completeTripSchema, reopenTripSchema, cancelTripSchema } = await import("../src/travel-plans/closeout.js");
  const base = { expectedVersion: 3, idempotencyKey: "10000000-0000-4000-8000-000000000001" };
  const blank = completeTripSchema.parse({ ...base, note: "  ", earlyReason: "" });
  assert.deepEqual([blank.note, blank.earlyReason, blank.overrides], [undefined, undefined, []], "Blank optional text is left out");
  assert.throws(() => completeTripSchema.parse({ ...base, overrides: [{ item: "balance", reason: "x" }] }), "Warnings are never overridden");
  assert.throws(() => completeTripSchema.parse({ ...base, overrides: [{ item: "credit", reason: "" }] }));
  assert.throws(() => completeTripSchema.parse({ ...base, overrides: [{ item: "credit", reason: "a" }, { item: "credit", reason: "b" }] }));
  assert.throws(() => completeTripSchema.parse({ ...base, completedBy: "someone" }), "Unknown fields are refused");
  assert.throws(() => reopenTripSchema.parse(base));
  assert.throws(() => cancelTripSchema.parse({ ...base, reason: "x".repeat(501) }));
  assert.throws(() => completeTripSchema.parse({ ...base, idempotencyKey: "not-a-uuid" }));
});
