import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { createInlinePortal } from "../src/portal/inline.js";
import { travelPlanRoutes } from "../src/travel-plans/routes.js";
import { portalSearchRoutes } from "../src/portal/search.js";

test("embedded CMS is host-scoped, Access-protected, and uses same-process API routing", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "twe-inline-cms-"));
  await writeFile(path.join(directory, "index.html"), "<!doctype html><title>Private TWE CMS</title>");
  await writeFile(path.join(directory, "main.js"), "window.cms = true;");
  const settings = { portalOrigin: "https://cms.example.test", secure: true };
  const diagnostics = [];
  const { guard, serve } = createInlinePortal({
    settings,
    logger: { warn: (fields) => diagnostics.push(fields) },
    verifier: { async verify(assertion) {
      if (assertion === "wrong-audience-secret") throw Object.assign(new Error("SECRET token payload"), {
        code: "ERR_JWT_CLAIM_VALIDATION_FAILED", claim: "aud", payload: { email: "private@example.invalid" },
      });
      if (assertion !== "synthetic-valid") throw new Error("Invalid synthetic assertion");
    } },
    distDirectory: directory,
  });
  const app = express();
  app.use((req, _res, next) => { req.requestId = "synthetic-request"; next(); });
  app.use(guard);
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.get("/readyz", (_req, res) => res.json({ ready: true }));
  app.get("/api/auth/status", (_req, res) => res.json({ data: { configured: true, mode: "cloudflare_access" } }));
  app.get("/api/auth/session", (_req, res) => res.status(401).json({ error: "No session" }));
  app.post("/api/auth/access-session", (_req, res) => res.status(201).json({ data: { signedIn: true } }));
  const organisationId = "10000000-0000-4000-8000-000000000001";
  app.use("/api/agent/search", (req, res, next) => {
    if (req.headers.cookie !== "twe_session=fixture") return res.sendStatus(401);
    req.staff = { id: "fixture-staff", organisationId, role: "owner" };
    next();
  }, portalSearchRoutes({ organisationId, pool: { async query() { return { rows: [] }; } } }));
  app.post("/api/public/inquiries", (_req, res) => res.status(202).end());
  app.use(serve);
  app.use((_req, res) => res.status(404).end());

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const request = (url, { host = "cms.example.test", method = "GET", assertion, headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1", port: server.address().port, path: url, method,
        headers: { host, ...(assertion ? { "cf-access-jwt-assertion": assertion } : {}), ...headers },
      }, res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({
          status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"),
        }));
      });
      req.on("error", reject);
      req.end(body);
    });

  try {
    assert.equal((await request("/healthz")).status, 200);
    assert.equal((await request("/readyz")).status, 401);
    assert.equal((await request("/")).status, 401);
    assert.equal((await request("/main.js")).status, 401);
    assert.equal((await request("/api/auth/status")).status, 401);
    assert.equal((await request("/api/auth/status", { assertion: "invalid" })).status, 401);
    assert.equal((await request("/api/auth/status", { assertion: ["synthetic-valid", "synthetic-valid"] })).status, 401);
    const mismatch = await request("/", { assertion: "wrong-audience-secret" });
    assert.equal(mismatch.status, 401);
    assert.equal(JSON.parse(mismatch.body).error.message, "Cloudflare Access authentication is required.");
    assert.ok(diagnostics.some(entry => entry.reason === "assertion_missing"));
    assert.ok(diagnostics.some(entry => entry.reason === "assertion_header_invalid"));
    assert.deepEqual(diagnostics.at(-1), {
      eventName: "portal.access.rejected", requestId: "synthetic-request", reason: "aud_invalid",
    });
    assert.doesNotMatch(JSON.stringify(diagnostics), /SECRET|private@example|wrong-audience-secret/);
    const diagnosticCount = diagnostics.length;

    const status = await request("/api/auth/status", { assertion: "synthetic-valid" });
    assert.equal(status.status, 200);
    assert.equal(diagnostics.length, diagnosticCount);
    assert.equal(status.headers.location, undefined);
    assert.equal(JSON.parse(status.body).data.mode, "cloudflare_access");
    assert.equal(status.headers["cache-control"], "private, no-store");
    assert.equal(status.headers["x-robots-tag"], "noindex, nofollow");
    assert.match(status.headers["content-security-policy"], /connect-src 'self'/);
    // Phone photos decode in a blob worker; scripts still never use eval.
    assert.match(status.headers["content-security-policy"], /worker-src 'self' blob:/);
    assert.doesNotMatch(status.headers["content-security-policy"], /unsafe-eval/);

    const home = await request("/", { assertion: "synthetic-valid" });
    assert.equal(home.status, 200);
    assert.match(home.body, /Private TWE CMS/);
    assert.equal((await request("/main.js", { assertion: "synthetic-valid" })).status, 200);
    assert.equal((await request("/api/auth/session", { assertion: "synthetic-valid" })).status, 401);
    assert.equal((await request("/api/auth/login", { assertion: "synthetic-valid" })).status, 404);
    assert.equal((await request("/api/agent/search?q=Gift")).status, 401);
    assert.equal((await request("/api/agent/search?q=Gift", { assertion: "synthetic-valid" })).status, 401);
    const search = await request("/api/agent/search?q=GiFt", { assertion: "synthetic-valid", headers: { cookie: "twe_session=fixture" } });
    assert.equal(search.status, 200);
    assert.ok(JSON.parse(search.body).data.items.some(item => item.section === "forms"));
    assert.equal(search.headers["cache-control"], "private, no-store");
    assert.equal((await request("/api/agent/search?q=Gift", { assertion: "synthetic-valid", method: "POST" })).status, 404);
    assert.equal((await request("/api/agent/search/other", { assertion: "synthetic-valid" })).status, 404);
    assert.equal((await request("/api/public/inquiries", { assertion: "synthetic-valid", method: "POST", headers: { origin: settings.portalOrigin } })).status, 404);
    assert.equal((await request("/api/agent/../auth/session", { assertion: "synthetic-valid" })).status, 404);
    assert.equal((await request("/api/auth/access-session", { assertion: "synthetic-valid", method: "POST" })).status, 403);
    assert.equal((await request("/api/auth/access-session", { assertion: "synthetic-valid", method: "POST", headers: { origin: settings.portalOrigin } })).status, 201);
    assert.equal((await request("/api/auth/status", { assertion: "synthetic-valid", host: "api.example.test" })).status, 200);
    assert.equal((await request("/index.html", { assertion: "synthetic-valid", host: "api.example.test" })).status, 404);
    assert.equal((await request("/api/public/inquiries", { method: "POST", host: "api.example.test" })).status, 202);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test("retired portal /demo stays unavailable with verified Access and an obsolete flag", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "twe-portal-demo-"));
  await writeFile(path.join(directory, "index.html"), "<!doctype html><title>Staging demo frontend</title>");
  const settings = { portalOrigin: "https://portal-staging.travelwitheasegh.com", secure: true };
  const serverErrors = [];
  const setup = enabled => {
    const { guard, serve } = createInlinePortal({
      settings, distDirectory: directory, stagingDemoEnabled: enabled,
      verifier: { async verify(value) { if (value !== "verified-access") throw new Error("invalid assertion"); } },
    });
    const app = express();
    app.use((req, _res, next) => { req.requestId = "demo-test"; next(); });
    app.use(guard);
    app.get("/api/auth/session", (_req, res) => res.sendStatus(401));
    app.use(serve);
    app.use((_req, res) => res.sendStatus(404));
    app.use((error, _req, res, _next) => {
      serverErrors.push(error.code);
      if (!res.headersSent) res.sendStatus(500);
      else res.end();
    });
    return app;
  };
  const requests = async enabled => {
    const server = setup(enabled).listen(0, "127.0.0.1");
    await once(server, "listening");
    const send = (route, assertion, method = "GET") => new Promise((resolve, reject) => {
      const req = http.request({
        // Each isolated server is closed between cases; never reuse its socket.
        agent: false,
        host: "127.0.0.1", port: server.address().port, path: route, method,
        headers: { Host: "portal-staging.travelwitheasegh.com",
          ...(assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {}) },
      }, res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({
          status: res.statusCode, body: Buffer.concat(chunks).toString(),
          headers: res.headers,
        }));
      });
      req.on("error", reject); req.end();
    });
    try {
      const unsigned = await send("/demo");
      assert.equal(unsigned.status, 401);
      assert.equal((await send("/demo", "invalid")).status, 401);
      const accepted = await send("/demo", "verified-access");
      assert.equal(accepted.status, 404);
      assert.equal((await send("/demo/", "verified-access")).status, 404);
      assert.equal((await send("/demo", "verified-access", "POST")).status, 404);
      assert.equal((await send("/demo/api/auth/session", "verified-access")).status, 404);
      assert.equal((await send("/api/auth/session", "verified-access")).status, 401);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  };
  try { await requests(false); await requests(true); assert.deepEqual(serverErrors, []); }
  finally { await rm(directory, { recursive: true, force: true }); }
});

test("a staff preview passes the hosted portal guard and returns the client projection", async () => {
  const pass = (_req, _res, next) => next();
  const { guard } = createInlinePortal({ settings: { portalOrigin: "https://cms.example.test", secure: true }, distDirectory: tmpdir(),
    verifier: { async verify(assertion) { if (assertion !== "synthetic-valid") throw new Error("denied"); } } });
  const app = express();
  app.use((req, _res, next) => { req.requestId = "synthetic-request"; next(); });
  app.use(guard);
  app.use(express.json());
  app.use("/api/agent/travel-plans", travelPlanRoutes({ auth: { requireMutation: pass, requirePermission: () => pass },
    repository: { pool: {}, organisationId: "tenant-a", get: async () => ({ stage: "proposal" }) } }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const body = JSON.stringify({ body: { schemaVersion: 1, trip: { title: "Trip", destination: "Accra", startDate: "2027-01-01", endDate: "2027-01-10", currency: "GHS" }, cover: { layout: "classic", headline: "Trip" }, sections: [], closing: { heading: "Enjoy", message: "Safe travels" } } });
  const preview = headers => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/agent/travel-plans/TP-ABCDEF123456/client-preview",
      headers: { host: "cms.example.test", "content-type": "application/json", "content-length": Buffer.byteLength(body), ...headers } }, res => {
      const chunks = []; res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject); req.end(body);
  });
  try {
    const allowed = await preview({ origin: "https://cms.example.test", "cf-access-jwt-assertion": "synthetic-valid" });
    assert.equal(allowed.status, 200, allowed.body);
    assert.equal(JSON.parse(allowed.body).data.document.trip.destination, "Accra");
    assert.equal((await preview({ origin: "https://cms.example.test" })).status, 401);
    assert.equal((await preview({ origin: "https://other.example.test", "cf-access-jwt-assertion": "synthetic-valid" })).status, 403);
  } finally { server.close(); }
});
