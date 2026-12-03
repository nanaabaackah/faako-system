import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { administrationRoutes } from "../src/auth/administration-routes.js";
import { hasPermission } from "../src/auth/permissions.js";
import { Administration } from "../src/auth/administration.js";

test("staff inventory exposes only a verified invitation email and preserves the current verified session email", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const actor = { id: "owner-id", role: "owner", organisationId, email: "current@example.invalid" };
  const calls = [];
  const pool = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("SELECT id, role FROM twe.staff_users")) return { rows: [{ id: actor.id, role: "owner" }], rowCount: 1 };
    return { rows: [
      { id: actor.id, role: "owner", active: true, created_at: new Date(), email: "old@example.invalid" },
      { id: "editor-id", role: "editor", active: true, created_at: new Date(), email: "editor@example.invalid" },
    ], rowCount: 2 };
  } };
  const rows = await new Administration(pool, organisationId, {}, "staging").staff(actor);
  assert.equal(rows[0].email, actor.email);
  assert.equal(rows[1].email, "editor@example.invalid");
  const inventory = calls.find(call => call.sql.includes("LEFT JOIN LATERAL"));
  assert.ok(inventory);
  assert.match(inventory.sql, /accepted_at IS NOT NULL/);
  assert.doesNotMatch(JSON.stringify(rows), /subject|issuer|audience/);
});

test("role endpoint requires CSRF, Superadmin and a strict, versioned role request", async (context) => {
  let role = "owner",
    calls = 0;
  const auth = {
    requireMutation: (req, res, next) =>
      req.get("X-CSRF-Token") === "test-csrf" ? next() : res.sendStatus(403),
    requirePermission: (permission) => (req, res, next) => {
      req.staff = { id: "actor", role, organisationId: "test" };
      return hasPermission(req.staff, permission, "test")
        ? next()
        : res.sendStatus(403);
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.requestId = "role-test";
    next();
  });
  app.use(
    administrationRoutes(
      {
        resolveStaffReference: async (_actor, reference) => reference,
        changeRole: async () => {
          calls++;
          return { role: "owner" };
        },
      },
      auth,
    ),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/staff/10000000-0000-4000-8000-000000000001/role`;
  const input = {
    role: "owner",
    expectedRole: "editor",
    approvalReference: "ROLE-TEST",
  };
  const send = (body = input, csrf = true) =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": "test-csrf" } : {}),
      },
      body: JSON.stringify(body),
    });
  for (role of ["owner", "editor"]) assert.equal((await send()).status, 403);
  role = "platform_admin";
  assert.equal((await send(input, false)).status, 403);
  for (const change of [
    { role: "platform_admin" },
    { expectedRole: "platform_admin" },
    { approvalReference: "" },
    { organisationId: "foreign" },
  ])
    assert.equal((await send({ ...input, ...change })).status, 400);
  const response = await send();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).meta.requestId, "role-test");
  assert.equal(calls, 1);
});
