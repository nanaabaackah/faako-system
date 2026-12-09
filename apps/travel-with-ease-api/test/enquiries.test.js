import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import express from "express";
import { enquiriesRoutes } from "../src/enquiries/routes.js";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";

const organisation = "10000000-0000-4000-8000-000000000001";
const enquiry = "10000000-0000-4000-8000-000000000002";
const actor = "10000000-0000-4000-8000-000000000003";
const sample = { id: enquiry, kind: "personalised", status: "new",
  contact: { name: "Synthetic traveller", email: "private@example.invalid", phone: "+233200000000" },
  details: { destination: "Synthetic place", notes: "Private itinerary notes" },
  created_at: new Date("2026-10-27T00:00:00Z"), updated_at: new Date("2026-10-27T00:00:00Z"), version: "10" };

test("Owner, Editor and approved Superadmin may update tenant-scoped enquiries", () => {
  assert.ok(ROLE_PERMISSIONS.owner.includes("enquiries.write"));
  assert.ok(ROLE_PERMISSIONS.editor.includes("enquiries.write"));
  assert.equal(ROLE_PERMISSIONS.platform_admin.includes("enquiries.write"), true);
});

test("enquiry inbox uses scoped queries, CSRF, version matching and an atomic audit", async () => {
  const queries = [];
  let revision = "10";
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
      if (sql.includes("INSERT INTO twe.enquiries")) return { rowCount: 1, rows: [{
        id: values[0], kind: "personalised", status: "new", contact: values[2], details: values[3],
        created_at: sample.created_at, updated_at: sample.updated_at, version: "1",
      }] };
      if (sql.includes("UPDATE twe.enquiries")) return { rows: values[3] === revision
        ? [{ ...sample, status: values[2], version: String(Number(revision) + 1) }] : [] };
      if (sql.includes("INSERT INTO twe.audit_records")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected transaction query");
    },
    release() {},
  };
  const pool = {
    async connect() { return client; },
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes("GROUP BY status")) return { rows: [{ status: "new", count: 42 }, { status: "contacted", count: 31 }] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("LIMIT 26")) return { rows: [{
        id: sample.id, kind: sample.kind, status: sample.status,
        contact_name: sample.contact.name, created_at: sample.created_at,
        source: null, entry_type: null, service_title: null, service_id: null,
        package_title: null, package_id: null,
      }] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("xmin::text")) return { rows: [sample] };
      throw new Error("Unexpected read query");
    },
  };
  const auth = {
    requirePermission: permission => (req, res, next) =>
      permission === "enquiries.write" && req.headers["x-role"] !== "owner"
        ? res.sendStatus(403) : next(),
    requireMutation: (req, res, next) =>
      req.headers["x-csrf-token"] === "synthetic-csrf" ? next() : res.sendStatus(403),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.requestId = "synthetic-request";
    req.staff = { id: actor, role: req.headers["x-role"] || "owner", organisationId: organisation };
    next();
  });
  app.use("/api/agent/inquiries", enquiriesRoutes({ pool, organisationId: organisation, auth }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const request = (url, { method = "GET", role = "owner", csrf, json } = {}) =>
    new Promise((resolve, reject) => {
      const payload = json ? JSON.stringify(json) : null;
      const req = http.request({ host: "127.0.0.1", port: server.address().port, path: url, method,
        headers: { "x-role": role, ...(csrf ? { "x-csrf-token": csrf } : {}),
          ...(payload ? { "content-type": "application/json" } : {}) } }, res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }));
      });
      req.on("error", reject);
      req.end(payload);
    });
  try {
    assert.equal((await request("/api/agent/inquiries?status=bogus")).status, 400);
    assert.equal((await request("/api/agent/inquiries?offset=-1")).status, 400);
    const summary = await request("/api/agent/inquiries/summary");
    assert.equal(summary.status, 200);
    assert.deepEqual(JSON.parse(summary.text).data.counts, { new: 42, contacted: 31, closed: 0 });
    assert.deepEqual(queries.find(item => item.sql.includes("GROUP BY status")).values, [organisation]);
    const list = await request("/api/agent/inquiries?status=new&kind=personalised&offset=0");
    assert.equal(list.status, 200);
    const listPayload = JSON.parse(list.text).data;
    assert.equal(listPayload.items[0].contact.name, "Synthetic traveller");
    assert.deepEqual(Object.keys(listPayload.items[0].contact), ["name"]);
    assert.equal("details" in listPayload.items[0], false);
    assert.doesNotMatch(list.text, /private@example|233200000000|Synthetic place|Private itinerary notes/);
    const listQuery = queries.findLast((item) => item.sql.includes("LIMIT 26"));
    assert.doesNotMatch(listQuery.sql, /SELECT[^]*\bcontact\s*,|SELECT[^]*\bdetails\s*,/i);
    assert.match(listQuery.sql, /contact->>'name'/);
    const filtered = await request("/api/agent/inquiries?category=package&service=full_planning&package=Zanzibar&search=Synthetic");
    assert.equal(filtered.status, 200);
    const filteredQuery = queries.findLast((item) => item.sql.includes("LIMIT 26"));
    assert.match(filteredQuery.sql, /details->>'entryType'/);
    assert.match(filteredQuery.sql, /details->>'selectedServiceId'/);
    assert.match(filteredQuery.sql, /details->>'selectedPackageTitle'/);
    assert.match(filteredQuery.sql, /contact->>'name'/);
    assert.deepEqual(filteredQuery.values.slice(1, 5), ["package", "full_planning", "%Zanzibar%", "%Synthetic%"]);
    const detailed = await request(`/api/agent/inquiries/${enquiry}`);
    assert.equal(detailed.status, 200);
    assert.match(detailed.text, /private@example|233200000000|Synthetic place|Private itinerary notes/);
    const manualId = "10000000-0000-4000-8000-000000000004";
    assert.equal((await request("/api/agent/inquiries", { method: "POST", csrf: "synthetic-csrf",
      json: { idempotencyKey: manualId, name: "Phone traveller", email: "", phone: "", channel: "telephone", summary: "Requested a call" } })).status, 400);
    const manual = await request("/api/agent/inquiries", { method: "POST", csrf: "synthetic-csrf",
      json: { idempotencyKey: manualId, name: "Phone traveller", email: "", phone: "+233200000001", channel: "telephone", summary: "Requested a call" } });
    assert.equal(manual.status, 201);
    assert.equal(JSON.parse(manual.text).data.details.source, "manual_telephone");
    const manualInsert = queries.find(item => item.sql.includes("INSERT INTO twe.enquiries"));
    assert.equal(manualInsert.values[0], manualId);
    assert.equal(queries.some(item => item.sql.includes("notification_outbox")), false);
    assert.equal((await request(`/api/agent/inquiries/${enquiry}/status`, { method: "POST",
      json: { status: "contacted", expectedVersion: 10 } })).status, 403);
    assert.equal((await request(`/api/agent/inquiries/${enquiry}/status`, { method: "POST",
      role: "platform_admin", csrf: "synthetic-csrf",
      json: { status: "contacted", expectedVersion: 10 } })).status, 403);
    assert.equal((await request(`/api/agent/inquiries/${enquiry}/status`, { method: "POST",
      csrf: "synthetic-csrf", json: { status: "contacted", expectedVersion: 9 } })).status, 409);
    const updated = await request(`/api/agent/inquiries/${enquiry}/status`, { method: "POST",
      csrf: "synthetic-csrf", json: { status: "contacted", expectedVersion: 10 } });
    assert.equal(updated.status, 200);
    assert.equal(JSON.parse(updated.text).data.status, "contacted");
    assert.equal(queries.filter(item => item.sql.includes("INSERT INTO twe.audit_records")).length, 2);
    assert.ok(queries.some(item => item.sql.includes("organisation_id = $1") && item.values[0] === organisation));
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
