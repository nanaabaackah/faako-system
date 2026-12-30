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
  created_at: new Date("2026-10-27T00:00:00Z"), updated_at: new Date("2026-10-27T00:00:00Z"), archived_at: null, version: 10 };

test("Owner, Editor and approved Superadmin may update tenant-scoped enquiries", () => {
  assert.ok(ROLE_PERMISSIONS.owner.includes("enquiries.write"));
  assert.ok(ROLE_PERMISSIONS.editor.includes("enquiries.write"));
  assert.equal(ROLE_PERMISSIONS.platform_admin.includes("enquiries.write"), true);
});

test("enquiry inbox uses scoped queries, CSRF, version matching and an atomic audit", async () => {
  const queries = [];
  let revision = 10;
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
      if (sql.includes("INSERT INTO twe.enquiries")) return { rowCount: 1, rows: [{
        id: values[0], kind: "personalised", status: "new", contact: values[2], details: values[3],
        created_at: sample.created_at, updated_at: sample.updated_at, archived_at: null, version: 0,
      }] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("FOR UPDATE"))
        return { rows: values[2] === revision ? [{ ...sample, version: revision }] : [] };
      if (sql.includes("INSERT INTO twe.enquiry_revisions")) return { rowCount: 1, rows: [] };
      if (sql.includes("UPDATE twe.enquiries") && sql.includes("SET status")) {
        if (values[3] !== revision) return { rows: [] };
        revision += 1;
        return { rows: [{ ...sample, status: values[2], version: revision }] };
      }
      if (sql.includes("UPDATE twe.enquiries") && sql.includes("SET contact")) {
        if (values[5] !== revision) return { rows: [] };
        revision = values[2];
        return { rows: [{ ...sample, contact: values[3], details: values[4], version: revision }] };
      }
      if (sql.includes("UPDATE twe.enquiries") && sql.includes("SET archived_at")) {
        if (values[3] !== revision) return { rows: [] };
        revision += 1;
        return { rows: [{ ...sample, archived_at: values[2] ? new Date("2026-10-28T00:00:00Z") : null, version: revision }] };
      }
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
        archived_at: null,
        source: null, entry_type: null, service_title: null, service_id: null,
        package_title: null, package_id: null,
      }] };
      if (sql.includes("SELECT 1 FROM twe.enquiries")) return { rows: [{ "?column?": 1 }] };
      if (sql.includes("FROM twe.enquiry_revisions")) return { rows: [{
        version: 11, contact: sample.contact, details: sample.details,
        change_kind: "staff_correction", reason: "Traveller confirmed the correction.", created_at: sample.updated_at,
      }] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("version")) return { rows: [{ ...sample, version: revision }] };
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
    assert.equal((await request("/api/agent/inquiries?archived=invalid")).status, 400);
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
    assert.match(listQuery.sql, /archived_at IS NULL/);
    const archived = await request("/api/agent/inquiries?archived=only");
    assert.equal(archived.status, 200);
    assert.match(queries.findLast(item => item.sql.includes("LIMIT 26")).sql, /archived_at IS NOT NULL/);
    const filtered = await request("/api/agent/inquiries?category=package&service=full_planning&package=Zanzibar&search=Synthetic");
    assert.equal(filtered.status, 200);
    const filteredQuery = queries.findLast((item) => item.sql.includes("LIMIT 26"));
    assert.match(filteredQuery.sql, /details->>'entryType'/);
    assert.match(filteredQuery.sql, /details->>'selectedServiceId'/);
    assert.match(filteredQuery.sql, /details->>'selectedPackageTitle'/);
    assert.match(filteredQuery.sql, /contact->>'name'/);
    // Destination and email can be searched, but the list never returns them.
    assert.match(filteredQuery.sql, /contact->>'email' ILIKE[^]*details->>'destination'\) ILIKE/);
    assert.doesNotMatch(filteredQuery.sql.split("FROM twe.enquiries")[0], /email|destination/);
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
    assert.equal(JSON.parse(updated.text).data.version, 11);
    const edited = await request(`/api/agent/inquiries/${enquiry}`, { method: "PATCH", csrf: "synthetic-csrf",
      json: { expectedVersion: 11, reason: "Traveller confirmed the correction.", name: "Corrected traveller", summary: "Corrected request" } });
    assert.equal(edited.status, 200);
    assert.equal(JSON.parse(edited.text).data.version, 12);
    assert.equal(JSON.parse(edited.text).data.contact.name, "Corrected traveller");
    assert.equal(queries.filter(item => item.sql.includes("INSERT INTO twe.enquiry_revisions")).length, 2);
    const revisions = await request(`/api/agent/inquiries/${enquiry}/revisions`);
    assert.equal(revisions.status, 200);
    assert.equal(JSON.parse(revisions.text).data.items[0].changeKind, "staff_correction");
    const archivedResult = await request(`/api/agent/inquiries/${enquiry}/archive`, { method: "POST", csrf: "synthetic-csrf",
      json: { archived: true, expectedVersion: 12 } });
    assert.equal(archivedResult.status, 200);
    assert.equal(JSON.parse(archivedResult.text).data.archived, true);
    const restored = await request(`/api/agent/inquiries/${enquiry}/archive`, { method: "POST", csrf: "synthetic-csrf",
      json: { archived: false, expectedVersion: 13 } });
    assert.equal(restored.status, 200);
    assert.equal(JSON.parse(restored.text).data.archived, false);
    assert.equal(queries.filter(item => item.sql.includes("INSERT INTO twe.audit_records")).length, 5);
    assert.ok(queries.some(item => item.sql.includes("organisation_id = $1") && item.values[0] === organisation));
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});


test("Editor corrections await approval, reject stale data and retain the original", async (context) => {
  const editor = "10000000-0000-4000-8000-000000000005";
  let current = structuredClone(sample);
  let pending;
  const history = [];
  const reviewAlerts = [];
  const client = {
    async query(sql, values) {
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [] };
      if (sql.includes("FROM twe.enquiries") && sql.includes("FOR UPDATE"))
        return { rows: values[0] === organisation && values[1] === enquiry && (values.length === 2 || values[2] === current.version) ? [structuredClone(current)] : [] };
      if (sql.includes("INSERT INTO twe.enquiry_correction_requests")) {
        if (pending?.status === "pending") return { rows: [] };
        pending = { id: values[0], base_version: values[3], base_fingerprint: values[4], changes: values[5], reason: values[6], requested_by: values[7], status: "pending" };
        return { rows: [{ id: pending.id }] };
      }
      if (sql.includes("FROM twe.enquiry_correction_requests"))
        return { rows: pending?.status === "pending" && values[2] === pending.id ? [structuredClone(pending)] : [] };
      if (sql.includes("INSERT INTO twe.enquiry_revisions")) {
        history.push(values);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("UPDATE twe.enquiries SET contact")) {
        assert.equal(values[5], current.version);
        current = { ...current, version: values[2], contact: values[3], details: values[4] };
        return { rows: [structuredClone(current)], rowCount: 1 };
      }
      if (sql.includes("UPDATE twe.enquiry_correction_requests")) {
        pending.status = values[3];
        pending.decided_by = values[4];
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO twe.review_notification_outbox")) {
        reviewAlerts.push(values);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO twe.audit_records")) return { rows: [], rowCount: 1 };
      throw new Error("Unexpected correction query: " + sql);
    },
    release() {},
  };
  const pool = { connect: async () => client };
  const auth = {
    requirePermission: permission => (req, res, next) => ROLE_PERMISSIONS[req.staff.role]?.includes(permission) ? next() : res.sendStatus(403),
    requireMutation: (req, res, next) => req.headers["x-csrf-token"] === "synthetic-csrf" ? next() : res.sendStatus(403),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers["x-role"] || "editor";
    req.staff = { id: role === "editor" ? editor : actor, role, organisationId: organisation };
    req.requestId = "correction-test";
    next();
  });
  app.use("/api/agent/inquiries", enquiriesRoutes({ pool, organisationId: organisation, auth }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => { server.closeAllConnections(); server.close(); });
  const base = "http://127.0.0.1:" + server.address().port + "/api/agent/inquiries/" + enquiry;
  const write = (method, suffix, role, json) => fetch(base + suffix, { method, headers: { "content-type": "application/json", "x-role": role, "x-csrf-token": "synthetic-csrf" }, body: JSON.stringify(json) });
  const change = { expectedVersion: 10, name: "Corrected traveller", reason: "Traveller confirmed" };
  const submitted = await write("PATCH", "", "editor", change);
  assert.equal(submitted.status, 202);
  const { correctionId } = (await submitted.json()).data;
  assert.equal(current.contact.name, sample.contact.name);
  assert.equal(current.version, 10);
  assert.equal(history.length, 0);
  assert.equal((await write("PATCH", "", "editor", change)).status, 409);
  assert.equal((await write("POST", "/corrections", "editor", { correctionId, decision: "approve" })).status, 403);
  const approved = await write("POST", "/corrections", "owner", { correctionId, decision: "approve" });
  assert.equal(approved.status, 200);
  assert.equal(current.contact.name, change.name);
  assert.equal(current.version, 11);
  assert.equal(history.length, 2);
  assert.equal(history[0][3].name, sample.contact.name);
  assert.equal(pending.decided_by, actor);
  assert.equal((await write("POST", "/corrections", "owner", { correctionId, decision: "approve" })).status, 409);
  const second = await write("PATCH", "", "editor", { ...change, expectedVersion: 11, name: "Second correction" });
  assert.equal(second.status, 202);
  const nextId = (await second.json()).data.correctionId;
  current.version++;
  assert.equal((await write("POST", "/corrections", "owner", { correctionId: nextId, decision: "approve" })).status, 409);
  assert.equal((await write("POST", "/corrections", "owner", { correctionId: nextId, decision: "return" })).status, 200);
  assert.equal(current.contact.name, change.name);
  assert.equal(pending.status, "returned");
  assert.deepEqual(reviewAlerts, [
    [organisation,"enquiry",enquiry,"review_requested",null],
    [organisation,"enquiry",enquiry,"approved",editor],
    [organisation,"enquiry",enquiry,"review_requested",null],
    [organisation,"enquiry",enquiry,"returned",editor],
  ]);
});
