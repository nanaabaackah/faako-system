import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { travelPlanBodySchema, travelPlanReferences } from "../src/travel-plans/schema.js";
import { travelPlanRoutes } from "../src/travel-plans/routes.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";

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
  for (const permission of ["plans.approve", "plans.deliver", "plans.documents.write", "plans.audit.read"]) assert.equal(ROLE_PERMISSIONS.editor.includes(permission), false);
});

test("protected portal routing allows only reviewed Travel Plan API shapes", () => {
  for (const [method, path] of [
    ["GET", "/api/agent/travel-plans"], ["POST", "/api/agent/travel-plans"],
    ["GET", "/api/agent/travel-plans/TP-ABCDEF123456"], ["GET", "/api/agent/travel-plans/TP-ABCDEF123456/revisions"],
    ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/draft"], ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/submit-review"],
    ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/approve"], ["POST", "/api/agent/travel-plans/TP-ABCDEF123456/convert"],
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
  role = "owner";
  const approved = await fetch(`${base}/TP-ABCDEF123456/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 1 }) });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).data.status, "approved");
  assert.equal((await fetch(`${base}/not-a-reference`)).status, 400);
});
