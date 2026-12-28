import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { travelPlanRoutes } from "../src/travel-plans/routes.js";
import { ProposalGroupOnlyError, enquiryIsGroup, proposalAllowedSql } from "../src/travel-plans/trip-type.js";

const enquiryId = "20000000-0000-4000-8000-000000000001";

test("a plan may be a proposal only when its enquiry is a group trip, or it has no enquiry", async () => {
  const sql = proposalAllowedSql("p");
  assert.match(sql, /p\.source_kind <> 'enquiry'/);
  assert.match(sql, /details->>'selectedServiceId'='group'/);
  const client = (service) => ({ query: async () => ({ rows: service === undefined ? [] : [{ service }] }) });
  assert.equal(await enquiryIsGroup(client("group"), "org", enquiryId), true);
  for (const service of ["full_planning", "premium", "readiness", null, undefined]) assert.equal(await enquiryIsGroup(client(service), "org", enquiryId), false);
});

test("a refused proposal returns a clear error and is audited without personal details", async (context) => {
  let role = "editor";
  const audits = [];
  const pool = { query: async (sql, values) => { audits.push({ sql, values }); return { rows: [] }; } };
  const repository = {
    pool, organisationId: "tenant",
    create: async () => { throw new ProposalGroupOnlyError(enquiryId); },
    turnIntoTravelPlan: async (reference, expectedVersion) => ({ reference, stage: "pack", status: "draft", version: expectedVersion + 1 }),
  };
  const auth = {
    requirePermission: (permission) => (req, res, next) => ROLE_PERMISSIONS[role].includes(permission) ? next() : res.status(403).json({ ok: false }),
    requireMutation: (req, _res, next) => { req.staff = { id: "30000000-0000-4000-8000-000000000001", organisationId: "tenant", role }; next(); },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "trip-type-test"; req.staff = { id: "30000000-0000-4000-8000-000000000001", organisationId: "tenant", role }; next(); });
  app.use("/api/agent/travel-plans", travelPlanRoutes({ repository, auth }));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/agent/travel-plans`;
  const post = (path, json) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(json) });

  const refused = await post("", { stage: "proposal", sourceKind: "enquiry", sourceId: enquiryId, body: {} });
  // Body validation runs first; send a valid body so the repository decides.
  assert.equal(refused.status, 400);
  const body = { schemaVersion: 1, trip: { title: "Solo", destination: "Accra", startDate: "2028-03-01", endDate: "2028-03-05", currency: "USD" },
    cover: { layout: "editorial", headline: "Solo", heroMediaId: null }, sections: [],
    closing: { visible: true, heading: "Ready", message: "Synthetic closing", action: "confirm", mediaId: null } };
  const response = await post("", { stage: "proposal", sourceKind: "enquiry", sourceId: enquiryId, body });
  assert.equal(response.status, 409);
  const error = (await response.json()).error;
  assert.equal(error.code, "proposal_group_only");
  assert.equal(error.message, "Proposals are only for group trips. Create a travel plan instead.");
  assert.equal(audits.length, 1);
  const [, organisationId, actorId, action, recordId, requestId] = audits[0].values;
  assert.deepEqual([organisationId, actorId, action, recordId, requestId], ["tenant", "30000000-0000-4000-8000-000000000001", "travel_plan.proposal_rejected_not_group", enquiryId, "trip-type-test"]);
  assert.doesNotMatch(JSON.stringify(audits), /@|Accra|Solo/);

  assert.equal((await post("/TP-ABCDEF123456/turn-into-travel-plan", { expectedVersion: 3 })).status, 200);
  assert.equal((await post("/TP-ABCDEF123456/turn-into-travel-plan", {})).status, 400);
  role = "platform_admin";
  assert.equal((await post("/TP-ABCDEF123456/turn-into-travel-plan", { expectedVersion: 3 })).status, 200);
  assert.equal(audits.length, 1, "Only refusals are audited by the route; the repository audits the change itself");
});
