import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { portalSearchRoutes, searchCatalogue } from "../src/portal/search.js";

const organisationId = "10000000-0000-4000-8000-000000000001";
const actor = role => ({ id: `staff-${role}`, organisationId, role });

test("portal catalogue search is typo tolerant and permission filtered", () => {
  assert.equal(searchCatalogue("packges", actor("editor")).some(item => item.title === "Packages page"), true);
  assert.equal(searchCatalogue("system", actor("owner")).some(item => item.section === "system"), false);
  assert.equal(searchCatalogue("staff", actor("editor")).some(item => item.section === "staff"), false);
  assert.equal(searchCatalogue("staff", actor("owner")).some(item => item.section === "staff"), true);
  assert.equal(searchCatalogue("security", actor("editor")).some(item => item.destination.pane === "security"), true);
  assert.ok(searchCatalogue("GiFt", actor("editor")).some(item => item.section === "forms"));
  assert.deepEqual(searchCatalogue("gift", { ...actor("owner"), organisationId: "foreign" }, organisationId), []);
});

test("portal record search remains role and tenant scoped", async context => {
  const queries = [];
  const pool = { async query(sql, values) {
    queries.push({ sql, values });
    if (sql.includes("twe.enquiries")) return { rows: [{ id: "enquiry-1", status: "new", contact_name: "Ama Mensah" }] };
    if (sql.includes("twe.media")) return { rows: [{ id: "media-1", alt_text: "Zanzibar beach" }] };
    throw new Error("Unexpected query");
  } };
  const app = express();
  app.use((req, _res, next) => { req.requestId = "request-1"; req.staff = actor(req.headers["x-role"] || "editor"); next(); });
  app.use("/api/agent/search", portalSearchRoutes({ pool, organisationId }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const request = async (query, role = "editor") => fetch(`http://127.0.0.1:${server.address().port}/api/agent/search?q=${encodeURIComponent(query)}`, { headers: { "x-role": role } });

  assert.equal((await request("x")).status, 400);
  const response = await request("Ama");
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.data.items.some(item => item.destination.enquiryId === "enquiry-1"), true);
  assert.equal(queries.length, 2);
  const typo = await (await request("Mensh")).json();
  assert.ok(typo.data.items.some(item => item.destination.enquiryId === "enquiry-1"));
  const miss = await (await request("zzzznoresultzzzz")).json();
  assert.equal(miss.data.items.length, 0);
  assert.ok(miss.data.alternatives.length > 0);
  assert.ok(miss.data.alternatives.every(item => item.section !== "system" && item.section !== "staff"));
  for (const query of queries) {
    assert.match(query.sql, /organisation_id=\$1/);
    assert.equal(query.values[0], organisationId);
  }
});
