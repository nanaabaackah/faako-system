import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { EventEmitter } from "node:events";
import express, { Router } from "express";
import { createApp } from "../src/app.js";
import { requestFailureFields, routePattern, safeErrorFields } from "../src/security/safe-error-log.js";
import { installProcessFailureHandlers } from "../src/security/process-failure.js";

test("error fields keep the class and a short code, never the message", () => {
  const database = Object.assign(new Error("duplicate key for ama@example.com"), { code: "23505" });
  assert.deepEqual(safeErrorFields(database), { errorName: "Error" , errorCode: "23505" });
  class TravelPlanError extends Error {}
  assert.deepEqual(safeErrorFields(new TravelPlanError("Plan TWE-1 for Ama")), { errorName: "TravelPlanError" });
  assert.deepEqual(safeErrorFields(Object.assign(new TypeError("x"), { code: "ECONNREFUSED" })), { errorName: "TypeError", errorCode: "ECONNREFUSED" });
  // Codes that look like data are dropped rather than logged.
  assert.deepEqual(safeErrorFields(Object.assign(new Error("x"), { code: "ama@example.com" })), { errorName: "Error" });
  assert.deepEqual(safeErrorFields(Object.assign(new Error("x"), { code: "has spaces in it" })), { errorName: "Error" });
  assert.deepEqual(safeErrorFields("a thrown string"), { errorName: "String" });
  assert.deepEqual(safeErrorFields(undefined), { errorName: "Error" });
  assert.doesNotMatch(JSON.stringify(safeErrorFields(database)), /ama|duplicate/);
});

test("route pattern names the matched route without ids, links or query strings", async (context) => {
  const seen = [];
  const router = Router();
  router.get("/:reference/items/:id", () => { throw new Error("private"); });
  router.post("/", () => { throw new Error("private"); });
  const app = express();
  app.use("/api/agent/travel-plans", router);
  app.get("/api/agent/leads", () => { throw new Error("private"); });
  app.use((error, req, res, _next) => { seen.push(requestFailureFields(req, error)); res.sendStatus(500); });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/agent/travel-plans/TWE-2027-0001/items/5d0c1e9e-0000-4000-8000-000000000000?email=ama@example.com`);
  await fetch(`${base}/api/agent/travel-plans`, { method: "POST" });
  await fetch(`${base}/api/agent/leads?token=abc`);
  assert.deepEqual(seen.map((entry) => entry.route), ["/api/agent/travel-plans/:reference/items/:id", "/api/agent/travel-plans", "/api/agent/leads"]);
  assert.deepEqual(seen.map((entry) => entry.method), ["GET", "POST", "GET"]);
  assert.doesNotMatch(JSON.stringify(seen), /TWE-2027|5d0c1e9e|ama@|token|abc|private/);
  assert.equal(routePattern({ originalUrl: "/missing" }), "unmatched");
  // A prefix segment that is not a fixed mount word is dropped, not logged.
  assert.equal(routePattern({ route: { path: "/:id" }, originalUrl: "/api/Secret-Link/42" }), "/:id");
});

test("server errors log at error level and rejected requests at warn level, both with the route and request ID", async (context) => {
  const logs = [];
  const app = createApp({
    repository: { async listLeads() { throw Object.assign(new Error("private-database-details"), { code: "57P01" }); } },
    agentToken: "test-only-credential",
    logger: { error(fields) { logs.push({ level: "error", ...fields }); }, warn(fields) { logs.push({ level: "warn", ...fields }); } },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { "content-type": "application/json", "x-request-id": "twe-logging-123" };
  assert.equal((await fetch(`${base}/api/agent/leads`, { headers: { ...headers, authorization: "Bearer test-only-credential" } })).status, 500);
  assert.equal((await fetch(`${base}/api/public/inquiries`, { method: "POST", headers, body: "{" })).status, 400);
  const failed = logs.filter((entry) => entry.eventName === "request.failed");
  assert.deepEqual(failed.map(({ level, status, code, route, requestId, errorName, errorCode }) => ({ level, status, code, route, requestId, errorName, errorCode })), [
    { level: "error", status: 500, code: "server_error", route: "/api/agent/leads", requestId: "twe-logging-123", errorName: "Error", errorCode: "57P01" },
    // A malformed body fails before routing, so no route matched yet.
    { level: "warn", status: 400, code: "validation_error", route: "unmatched", requestId: "twe-logging-123", errorName: "SyntaxError", errorCode: undefined },
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /private-database-details|test-only-credential/);
});

test("silent 503 paths now log a safe cause", async (context) => {
  const logs = [];
  const app = createApp({
    repository: { async ready() { throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432 user=twe"), { code: "ECONNREFUSED" }); } },
    logger: { error(fields) { logs.push(fields); }, warn() {} },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/readyz`, { headers: { "x-request-id": "twe-ready-1" } });
  assert.equal(response.status, 503);
  const entry = logs.find((item) => item.eventName === "readiness.failed");
  assert.equal(entry.route, "/readyz");
  assert.equal(entry.errorCode, "ECONNREFUSED");
  assert.equal(entry.requestId, "twe-ready-1");
  assert.doesNotMatch(JSON.stringify(logs), /10\.0\.0\.5|user=twe/);
});

test("unexpected process failures log the class only and exit 1 for a restart", async () => {
  for (const [event, eventName] of [["unhandledRejection", "process.unhandled_rejection"], ["uncaughtException", "process.uncaught_exception"]]) {
    const fakeProcess = new EventEmitter();
    const logs = [];
    const exits = [];
    const uninstall = installProcessFailureHandlers({
      logger: { fatal(fields) { logs.push(fields); } }, service: "api", processRef: fakeProcess, exit: (code) => exits.push(code), pauseMs: 1,
    });
    fakeProcess.emit(event, Object.assign(new RangeError("Plan for ama@example.com failed"), { code: "ERR_OUT_OF_RANGE" }));
    fakeProcess.emit(event, new Error("second failure is ignored"));
    assert.equal(fakeProcess.exitCode, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(exits, [1]);
    assert.deepEqual(logs, [{ eventName, service: "api", errorName: "RangeError", errorCode: "ERR_OUT_OF_RANGE" }]);
    uninstall();
    assert.equal(fakeProcess.listenerCount(event), 0);
  }
  // A logger that throws must not keep the process alive.
  const fakeProcess = new EventEmitter();
  const exits = [];
  installProcessFailureHandlers({ logger: { error() { throw new Error("log sink down"); } }, service: "worker", processRef: fakeProcess, exit: (code) => exits.push(code), pauseMs: 1 });
  fakeProcess.emit("uncaughtException", new Error("x"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(exits, [1]);
});

test("the API restarts up to ten times after a failure", async () => {
  const { readFile } = await import("node:fs/promises");
  const config = JSON.parse(await readFile(new URL("../railway.json", import.meta.url), "utf8"));
  assert.equal(config.deploy.restartPolicyType, "ON_FAILURE");
  assert.equal(config.deploy.restartPolicyMaxRetries, 10);
});
