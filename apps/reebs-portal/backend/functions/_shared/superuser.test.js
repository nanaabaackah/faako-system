import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isSuperuser, isSuperuserRole, presentSessionUser } from "./superuser.js";
import { hasAnyRole, hasPermission, isSystemAdminUser, normalizeRole } from "./accessControl.js";
import { VALID_USER_ROLE_KEYS } from "../users.js";

test("RB-28: a stored Superuser role is presented as an Owner with the superuser flag", () => {
  const presented = presentSessionUser({ id: 4, role: "Superuser", email: "system_admin@reebs.com" });
  assert.equal(presented.role, "Owner");
  assert.equal(presented.storedRole, "Superuser");
  assert.equal(presented.isSuperuser, true);
  assert.equal(presentSessionUser({ id: 1, role: "Owner" }).isSuperuser, false);
  assert.equal(hasAnyRole(presented, ["owner", "admin"]), true, "role-name checks keep working");
  assert.equal(normalizeRole("Superuser"), "owner");
});

test("RB-28: the superuser bypass comes from the role, never from the email address", () => {
  assert.equal(isSystemAdminUser({ role: "Owner", email: "system_admin@reebs.com" }), false);
  assert.equal(isSystemAdminUser({ role: "staff", email: "system_admin@reebs.com" }), false);
  assert.equal(hasPermission({ role: "staff", email: "system_admin@reebs.com" }, "users:write"), false);
  assert.equal(isSystemAdminUser(presentSessionUser({ role: "Superuser" })), true);
  assert.equal(isSuperuser({ role: " superuser " }), true);
  assert.equal(isSuperuserRole("Owner"), false);
});

test("RB-28: the Superuser role cannot be given through the API", () => {
  assert.equal(VALID_USER_ROLE_KEYS.has("superuser"), false);
  const users = readFileSync(new URL("../users.js", import.meta.url), "utf8");
  assert.match(users, /isSuperuserRole\(current\.role\) && !isSystemAdmin/);
});

test("RB-28: no handler or page treats the old address as a grant", () => {
  for (const file of ["../../../src/pages/AdminRoles/AdminRoles.jsx", "../../../src/pages/AdminSettings/AdminSettings.jsx",
    "./organization.js", "./accessControl.js"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /=== SYSTEM_ADMIN_EMAIL|=== systemAdminEmail|normalizedAuthEmail/, file);
  }
  const migration = readFileSync(new URL("../../../prisma/migrations/20261225120000_superuser_role/migration.sql", import.meta.url), "utf8");
  assert.match(migration, /previousRole/);
  assert.match(migration, /<> 'superuser'/, "safe to run twice");
  assert.doesNotMatch(migration, /DROP|ALTER TABLE|DELETE/i);
});

test("RB-28: handlers that read the stored role directly also accept a Superuser", () => {
  const inventory = readFileSync(new URL("../inventory.js", import.meta.url), "utf8");
  assert.match(inventory, /isSuperuserRole\(role\) \|\| \["owner", "admin"\]/);
});
