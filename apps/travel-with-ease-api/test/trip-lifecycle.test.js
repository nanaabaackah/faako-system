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
  assert.equal((await fetch(`${base}?trips=true`)).status, 200);
  assert.equal(calls.at(-1).trips, true, "The CMS Trips tab lists confirmed trips only");
  assert.equal((await fetch(`${base}?trips=1`)).status, 400);
  // The checklist says whether automatic completion is switched on here.
  context.mock.method(TripCloseout.prototype, "checklist", async reference => ({ reference, version: 3 }));
  const previous = process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED;
  context.after(() => { if (previous === undefined) delete process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED; else process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED = previous; });
  delete process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED;
  assert.equal((await (await fetch(`${base}/TP-ABCDEF123456/closeout`)).json()).data.automaticCompletion, false);
  process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED = "true";
  assert.deepEqual((await (await fetch(`${base}/TP-ABCDEF123456/closeout`)).json()).data, { reference: "TP-ABCDEF123456", version: 3, automaticCompletion: true });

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

test("the Owner summary names trips by reference, caps the list and only reaches real inboxes in production", async () => {
  const { tripCloseoutDigestPayload } = await import("../src/travel-plans/closeout-digest.js");
  const config = environment => ({ environment, from: "Travel With Ease <no-reply@example.invalid>", portalOrigin: "https://portal.example.invalid" });
  const job = { environment: "production", completed_references: ["TP-AAAAAAAAAAAA"], completed_total: 3, blocked_references: [], blocked_total: 0 };
  const live = tripCloseoutDigestPayload(config("production"), job, "owner@example.invalid");
  assert.deepEqual(live.to, ["owner@example.invalid"]);
  assert.equal(live.subject, "Travel With Ease — Trip closeout summary");
  assert.match(live.text, /3 trips were completed automatically: TP-AAAAAAAAAAAA and 2 more\./);
  assert.match(live.text, /section=plans&lifecycle=awaiting_closeout/);
  assert.throws(() => tripCloseoutDigestPayload(config("production"), job, null), /recipient_unverified/);
  const staging = tripCloseoutDigestPayload(config("staging"), { ...job, environment: "staging", blocked_references: ["TP-BBBBBBBBBBBB"], blocked_total: 1 }, "owner@example.invalid");
  assert.deepEqual(staging.to, ["testing@travelwitheasegh.com"]);
  assert.match(staging.subject, /^\[STAGING\]/);
  assert.match(staging.text, /1 finished trip is past the automatic completion date/);
  assert.throws(() => tripCloseoutDigestPayload(config("staging"), job, "owner@example.invalid"), /delivery_configuration_changed/, "Environment must match");
  assert.throws(() => tripCloseoutDigestPayload(config("production"), { ...job, completed_references: ["Ama's trip"] }, "owner@example.invalid"), /delivery_configuration_changed/);
});

test("automatic completion is flag-gated per environment and logs counts only", async () => {
  const { TripAutoComplete } = await import("../src/travel-plans/autocomplete.js");
  assert.throws(() => new TripAutoComplete({}, "tenant", "nowhere"), /explicit tenant and environment/);
  assert.equal(new TripAutoComplete({}, "tenant", "staging", { enabled: "true" }).enabled, false, "Only a real true enables it");
  await assert.rejects(new TripAutoComplete({}, "tenant", "staging").run({ dryRun: false }), /not enabled/);
  const worker = readFileSync(new URL("../src/notifications/worker.js", import.meta.url), "utf8");
  assert.match(worker, /enabled: process\.env\.TWE_TRIP_AUTOCOMPLETE_ENABLED === "true"/);
  assert.match(worker, /logger\.info\(\{ eventName: "trip_autocomplete\.run", \.\.\.result \}/);
  assert.match(worker, /deliverOneTripCloseoutDigest\(closeoutDigestOutbox, reviewSender, logger\)/);
  const sql = readFileSync(new URL("../db/migrations/054_trip_autocomplete.sql", import.meta.url), "utf8").split("\n").filter(line => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(sql, /\bDROP\b|ALTER TABLE|DELETE FROM|TRUNCATE/i, "054 only adds tables");
  assert.match(sql, /PRIMARY KEY \(organisation_id, environment, run_date\)/);
  assert.match(sql, /UNIQUE \(organisation_id, environment, run_date, recipient_id\)/);
});

test("closeout settings: everyone with plan access reads them, only Owner or Superadmin saves", async (context) => {
  let role = "editor";
  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[role].includes(permission) ? next() : res.status(403).json({ ok: false }),
    requireMutation: (_req, _res, next) => next(),
  };
  context.mock.method(TripCloseout.prototype, "settings", async automatic => ({ autoCompleteDays: 14, version: 0, automaticCompletion: automatic }));
  context.mock.method(TripCloseout.prototype, "updateSettings", async body => ({ autoCompleteDays: body.autoCompleteDays, version: 1 }));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "closeout-settings"; req.staff = { id: "actor", organisationId: "tenant", role }; next(); });
  app.use("/api/agent/travel-plans", travelPlanRoutes({ repository: { pool: {}, organisationId: "tenant" }, auth }));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); context.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api/agent/travel-plans/closeout-settings`;
  const previous = process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED;
  context.after(() => { if (previous === undefined) delete process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED; else process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED = previous; });
  delete process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED;
  assert.deepEqual((await (await fetch(url)).json()).data, { autoCompleteDays: 14, version: 0, automaticCompletion: false });
  const save = () => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ autoCompleteDays: 21, expectedVersion: 0 }) });
  assert.equal((await save()).status, 403);
  role = "owner";
  assert.equal((await save()).status, 200);
  process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED = "true";
  assert.equal((await (await fetch(url)).json()).data.automaticCompletion, true);
  assert.equal(isAllowedPortalApiRoute("GET", "/api/agent/travel-plans/closeout-settings"), true);
  assert.equal(isAllowedPortalApiRoute("POST", "/api/agent/travel-plans/closeout-settings"), true);
});
