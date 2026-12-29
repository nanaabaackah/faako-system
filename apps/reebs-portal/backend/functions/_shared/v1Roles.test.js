import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hasAnyRole, hasPermission, normalizeRole } from "./accessControl.js";
import {
  canAssignUserRole,
  isRemovedUserRole,
  normalizeRoleKey,
  VALID_USER_ROLE_KEYS,
} from "../users.js";

const REMOVED = ["manager", "warehouse", "driver", "sales", "viewer", "custodian"];

test("v1 roles: only Owner, Admin, Staff and Water can be assigned", () => {
  assert.deepEqual([...VALID_USER_ROLE_KEYS].sort(), ["admin", "owner", "staff", "water"]);
  for (const role of REMOVED) {
    assert.equal(VALID_USER_ROLE_KEYS.has(role), false, role);
    assert.equal(isRemovedUserRole(role[0].toUpperCase() + role.slice(1)), true, role);
  }
  assert.equal(isRemovedUserRole("Staff"), false);
  assert.equal(canAssignUserRole({ role: "owner" }, "staff"), true);
  assert.equal(canAssignUserRole({ role: "owner" }, "admin"), false);
  // users.js and accountAccess.js refuse a removed role before it is mapped to Staff.
  for (const file of ["../users.js", "../accountAccess.js"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /isRemovedUserRole\(payload\.role\)/, file);
  }
});

test("v1 roles: a leftover removed label gets Staff permissions, never more", () => {
  for (const role of REMOVED) {
    assert.equal(normalizeRole(role), "staff", role);
    assert.equal(normalizeRoleKey(role), "staff", role);
    const user = { role: role[0].toUpperCase() + role.slice(1) };
    assert.equal(hasPermission(user, "inventory:read"), true, role);
    assert.equal(hasPermission(user, "inventory:write"), false, role);
    assert.equal(hasPermission(user, "inventory:adjust"), false, role);
    assert.equal(hasPermission(user, "inventory:cost_view"), false, role);
  }
});

test("v1 roles: a removed role named in an allowed list admits no one", () => {
  // Before 25 Dec this list let Managers in; Staff must not inherit it through the alias.
  assert.equal(hasAnyRole({ role: "staff" }, ["owner", "admin", "manager"]), false);
  assert.equal(hasAnyRole({ role: "manager" }, ["owner", "admin", "manager"]), false);
  assert.equal(hasAnyRole({ role: "driver" }, ["driver"]), false);
  assert.equal(hasAnyRole({ role: "owner" }, ["owner", "admin", "manager"]), true);
  assert.equal(hasAnyRole({ role: "sales" }, ["staff"]), true);
});

test("v1 roles: only owners and admins adjust stock", () => {
  const stock = readFileSync(new URL("../stock.js", import.meta.url), "utf8");
  assert.match(stock, /roles: \["owner", "admin"\],\s+permission: "inventory:adjust"/);
  assert.equal(hasPermission({ role: "staff" }, "inventory:adjust"), false);
  assert.equal(hasPermission({ role: "owner" }, "inventory:adjust"), true);
});

test("v1 roles: the migration moves removed roles to Staff with an audit entry", () => {
  const sql = readFileSync(
    new URL("../../../prisma/migrations/20261225130000_remove_v1_roles/migration.sql", import.meta.url),
    "utf8"
  );
  assert.match(sql, /IN \('manager', 'warehouse', 'driver', 'sales', 'viewer', 'custodian'\)/);
  assert.match(sql, /SET role = 'Staff'/);
  assert.match(sql, /'previousRole', t\.previous_role/);
  assert.match(sql, /"acceptedAt" IS NULL/);
  assert.doesNotMatch(sql, /\b(DELETE|DROP|TRUNCATE)\b/);
});
