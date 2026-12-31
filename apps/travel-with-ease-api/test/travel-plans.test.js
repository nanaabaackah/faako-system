import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { createTravelPlanSchema, travelPlanBodySchema, travelPlanReferences } from "../src/travel-plans/schema.js";
import { TravelPlanRepository } from "../src/travel-plans/repository.js";
import { travelPlanRoutes } from "../src/travel-plans/routes.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
import { readFileSync } from "node:fs";

const ids = {
  section: "10000000-0000-4000-8000-000000000001",
  day: "10000000-0000-4000-8000-000000000002",
  line: "10000000-0000-4000-8000-000000000003",
  option: "10000000-0000-4000-8000-000000000004",
  media: "10000000-0000-4000-8000-000000000005",
  document: "10000000-0000-4000-8000-000000000006",
  documentSection: "10000000-0000-4000-8000-000000000007",
};

const body = () => ({
  schemaVersion: 1,
  trip: { title: "Synthetic Istanbul", destination: "Istanbul", startDate: "2027-09-20", endDate: "2027-09-25", currency: "USD" },
  cover: { layout: "editorial", headline: "Istanbul", heroMediaId: ids.media },
  sections: [
    { id: ids.section, type: "itinerary", title: "Itinerary", visible: true, layout: "timeline", content: { days: [
      { id: ids.day, day: 1, date: "2027-09-20", title: "Arrival", experiences: [], media: [{ mediaId: ids.media, alt: "Synthetic destination" }] },
    ] } },
    { id: "10000000-0000-4000-8000-000000000008", type: "budget", title: "Budget", visible: true, layout: "comparison", content: { currency: "USD", basis: "per_person", options: [
      { id: ids.option, name: "Economy", recommended: true, lines: [{ id: ids.line, label: "Package", amountMinor: 125000, quantity: 2 }] },
    ] } },
    { id: ids.documentSection, type: "documents", title: "Documents", visible: false, layout: "checklist", content: { items: [
      { id: "10000000-0000-4000-8000-000000000009", documentId: ids.document, label: "Booking", classification: "sensitive" },
    ] } },
  ],
  closing: { visible: true, heading: "Ready to travel", message: "Confirm the next step.", action: "confirm", mediaId: null },
});

test("Travel Plan body is strict, date-consistent and calculates integer-minor-unit totals", () => {
  const parsed = travelPlanBodySchema.parse(body());
  assert.equal(parsed.sections[1].content.options[0].totalMinor, 250000);
  assert.deepEqual(travelPlanReferences(parsed), { mediaIds: [ids.media], documentIds: [ids.document] });
  for (const mutate of [
    (value) => { value.trip.endDate = "2027-09-19"; },
    (value) => { value.sections[0].content.days[0].date = "2027-09-26"; },
    (value) => { value.sections.push(structuredClone(value.sections[0])); },
    (value) => { value.sections[0].content.days.push({ ...structuredClone(value.sections[0].content.days[0]), id: "10000000-0000-4000-8000-000000000010" }); },
    (value) => { value.trip.currency = "usd"; },
    (value) => { value.sections[1].content.currency = "GHS"; },
    (value) => { value.sections[1].content.options[0].lines[0].amountMinor = Number.MAX_SAFE_INTEGER; },
    (value) => { const lines = value.sections[1].content.options[0].lines; lines[0].amountMinor = Number.MAX_SAFE_INTEGER; lines[0].quantity = 1; lines.push({ ...lines[0], id: "10000000-0000-4000-8000-000000000011", amountMinor: 1 }); },
    (value) => { value.scripts = ["alert(1)"]; },
  ]) {
    const invalid = body(); mutate(invalid);
    assert.equal(travelPlanBodySchema.safeParse(invalid).success, false);
  }
});

test("Travel Plan permissions preserve approval and delivery boundaries", () => {
  for (const role of ["platform_admin", "owner"]) {
    for (const permission of ["plans.read", "plans.write", "plans.approve", "plans.deliver", "plans.documents.manage", "plans.audit.read"]) assert.ok(ROLE_PERMISSIONS[role].includes(permission));
  }
  assert.ok(ROLE_PERMISSIONS.editor.includes("plans.read"));
  assert.ok(ROLE_PERMISSIONS.editor.includes("plans.write"));
  assert.ok(ROLE_PERMISSIONS.editor.includes("plans.review.submit"));
  for (const role of ["owner", "platform_admin"]) assert.equal(ROLE_PERMISSIONS[role].includes("plans.review.submit"), false);
  for (const permission of ["plans.approve", "plans.deliver", "plans.documents.write", "plans.audit.read"]) assert.equal(ROLE_PERMISSIONS.editor.includes(permission), false);
});

test("protected portal routing allows only reviewed Travel Plan API shapes", () => {
  for (const [method, path] of [
    ["GET", "/api/agent/travel-plans"], ["GET", "/api/agent/travel-plans/summary"], ["POST", "/api/agent/travel-plans"],
    ["GET", "/api/agent/travel-plans/TP-ABCDEF123456"], ["GET", "/api/agent/travel-plans/TP-ABCDEF123456/revisions"], ["GET", "/api/agent/travel-plans/TP-ABCDEF123456/conversion"],
    ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/draft"], ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/submit-review"],
    ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/approve"], ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/return-draft"], ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/convert"],
  ]) assert.equal(isAllowedPortalApiRoute(method, path), true);
  for (const [method, path] of [["DELETE", "/api/agent/travel-plans/TP-ABCDEF123456"], ["POST", "/api/agent/travel-plans/../../content/home"], ["GET", "/api/agent/travel-plans/TP-bad"]]) assert.equal(isAllowedPortalApiRoute(method, path), false);
});

test("Travel Plan routes enforce mutation permissions and structured responses", async (context) => {
  let role = "editor";
  const auth = {
    requirePermission: (permission) => (req, res, next) => ROLE_PERMISSIONS[role].includes(permission) ? next() : res.status(403).json({ ok: false }),
    requireMutation: (req, _res, next) => { req.staff = { id: "actor", organisationId: "tenant", role }; next(); },
  };
  const repository = {
    summary: async () => ({ proposal: { total: 2, statuses: { draft: 1, approved: 1 } }, pack: { total: 0, statuses: {} } }),
    returnToDraft: async () => ({ status: "draft" }),
    list: async () => [{ reference: "TP-ABCDEF123456" }],
    get: async () => ({ reference: "TP-ABCDEF123456", body: body() }),
    history: async () => [],
    create: async (input) => ({ reference: "TP-ABCDEF123456", version: 1, body: input.body }),
    save: async (_reference, nextBody, expectedVersion) => ({ reference: "TP-ABCDEF123456", version: expectedVersion + 1, body: nextBody }),
    submitForReview: async () => ({ status: "ready_for_review" }),
    approve: async () => ({ status: "approved" }),
    convertAcceptedProposal: async () => ({ stage: "pack", status: "draft" }),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "travel-plan-test"; req.staff = { id: "actor", organisationId: "tenant", role }; next(); });
  app.use("/api/agent/travel-plans", travelPlanRoutes({ repository, auth }));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/agent/travel-plans`;
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(`${base}/TP-ABCDEF123456/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 1 }) })).status, 403);
  const transition = action => fetch(`${base}/TP-ABCDEF123456/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 1 }) });
  assert.equal((await transition("submit-review")).status, 200);
  assert.equal((await transition("return-draft")).status, 403);
  assert.equal((await (await fetch(`${base}/summary`)).json()).data.proposal.total, 2);
  role = "owner";
  assert.equal((await transition("submit-review")).status, 403);
  assert.equal((await transition("return-draft")).status, 200);
  role = "platform_admin";
  assert.equal((await transition("submit-review")).status, 403);
  assert.equal((await transition("approve")).status, 200);
  role = "owner";
  const approved = await fetch(`${base}/TP-ABCDEF123456/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 1 }) });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).data.status, "approved");
  assert.equal((await fetch(`${base}/not-a-reference`)).status, 400);
});


test("Travel Plan dashboard counts are organisation-scoped and independent of pagination", async () => {
  const pool = { query: async (sql, params) => {
    assert.deepEqual(params, ["tenant"]);
    if (/AS lifecycle/.test(sql)) {
      assert.match(sql, /p\.organisation_id=\$1 AND p\.archived_at IS NULL GROUP BY 1/);
      return { rows: [{ lifecycle: "planning", count: 135, overdue: 0 }, { lifecycle: "awaiting_closeout", count: 5, overdue: 2 }, { lifecycle: "completed", count: 2, overdue: 0 }] };
    }
    assert.match(sql, /organisation_id=\$1 AND archived_at IS NULL GROUP BY stage,status/);
    return { rows: [{ stage: "proposal", status: "draft", count: 120 }, { stage: "proposal", status: "approved", count: 15 }, { stage: "pack", status: "delivered", count: 7 }] };
  } };
  const repository = new TravelPlanRepository(pool, "tenant");
  assert.deepEqual(await repository.summary(), {
    proposal: { total: 135, statuses: { draft: 120, approved: 15 } }, pack: { total: 7, statuses: { delivered: 7 } },
    lifecycle: { planning: 135, upcoming: 0, in_progress: 0, awaiting_closeout: 5, completed: 2, cancelled: 0, archived: 0, overdue: 2 },
  });
});

test("travel plan list and detail serialize calendar dates without driver-specific timestamps", () => {
  const repository = readFileSync(new URL("../src/travel-plans/repository.js", import.meta.url), "utf8");
  assert.match(repository, /p\.start_date::text AS start_date,p\.end_date::text AS end_date/g);
});

test("Approval transition accepts drafts and review submissions but rejects stale or invalid states", () => {
  const repository = new TravelPlanRepository({}, "tenant");
  for (const status of ["draft", "ready_for_review"]) repository.assertTransition({ status, version: 1 }, 1, ["draft", "ready_for_review"]);
  assert.throws(() => repository.assertTransition({ status: "sent", version: 1 }, 1, ["draft", "ready_for_review"]), { status: 409 });
  assert.throws(() => repository.assertTransition({ status: "draft", version: 2 }, 1, ["draft", "ready_for_review"]), { status: 409 });
});


test("creation supports direct travel packs and existing proposal requests",()=>{
  assert.equal(createTravelPlanSchema.parse({stage:"pack",sourceKind:"scratch",body:body()}).stage,"pack");
  assert.equal(createTravelPlanSchema.parse({sourceKind:"scratch",body:body()}).stage,"proposal");
  assert.equal(createTravelPlanSchema.safeParse({stage:"accepted",sourceKind:"scratch",body:body()}).success,false);
});

test("a plan with stops always takes its destination headline from them", () => {
  const plan = body();
  const parsed = travelPlanBodySchema.parse({ ...plan, trip: { ...plan.trip, destination: "Old text", destinations: [{ countryCode: "TR", place: " Istanbul " }, { countryCode: "KE" }] } });
  assert.equal(parsed.trip.destination, "Istanbul, Turkey · Kenya");
  const blank = travelPlanBodySchema.parse({ ...plan, trip: { ...plan.trip, destination: "", destinations: [{ countryCode: "KE", place: "Nairobi" }] } });
  assert.equal(blank.trip.destination, "Nairobi, Kenya");
  assert.equal(travelPlanBodySchema.parse(plan).trip.destination, plan.trip.destination, "without stops the typed destination stays");
  assert.throws(() => travelPlanBodySchema.parse({ ...plan, trip: { ...plan.trip, destinations: [{ countryCode: "ZZ" }] } }));
});
