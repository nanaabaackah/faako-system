import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessPath,
  getDefaultPathForUser,
  getModuleKeyForPath,
  hasModuleAccess,
  isModuleTurnedOff,
} from "./moduleAccess.js";

const userWithModules = (modules) => ({
  role: {
    permissions: {
      modules,
    },
  },
});

test("unrestricted users can reach any module route", () => {
  assert.equal(canAccessPath({ role: { name: "Admin" } }, "/proposals"), true);
  assert.equal(canAccessPath({ role: { name: "Admin" } }, "/projects"), true);
  assert.equal(canAccessPath({ role: { name: "Admin" } }, "/audit-logs"), true);
});

test("rent-only users keep the rent dashboard landing and profile access", () => {
  const rentOnlyUser = userWithModules(["rent"]);

  assert.equal(canAccessPath(rentOnlyUser, "/dashboard"), true);
  assert.equal(canAccessPath(rentOnlyUser, "/rent"), true);
  assert.equal(canAccessPath(rentOnlyUser, "/profile"), true);
  assert.equal(canAccessPath(rentOnlyUser, "/finance"), false);
  assert.equal(getDefaultPathForUser(rentOnlyUser), "/dashboard");
});

test("custom restricted users can only open their allowed module routes", () => {
  const reportsUser = userWithModules(["reports"]);

  assert.equal(canAccessPath(reportsUser, "/settings/notifications"), true);
  assert.equal(canAccessPath(reportsUser, "/dashboard"), false);
  assert.equal(canAccessPath(reportsUser, "/audit-logs"), false);
  assert.equal(getDefaultPathForUser(reportsUser), "/settings/notifications");
});

test("mixed rent roles default to rent while rent-only users keep dashboard landing", () => {
  const mixedRentUser = userWithModules(["rent", "reports"]);

  assert.equal(canAccessPath(mixedRentUser, "/dashboard"), false);
  assert.equal(canAccessPath(mixedRentUser, "/rent"), true);
  assert.equal(getDefaultPathForUser(mixedRentUser), "/rent");
});

test("a role without any known module fails closed", () => {
  for (const user of [
    { role: { name: "Landlord", permissions: { modules: [] } } },
    { role: { name: "Tenant", permissions: { modules: ["retired-module"] } } },
    { role: { name: "Landlord", permissions: null } },
    {},
    null,
  ]) {
    assert.equal(hasModuleAccess(user, "accounting"), false);
    assert.equal(canAccessPath(user, "/finance/invoices"), false);
    assert.equal(canAccessPath(user, "/profile"), true);
    assert.equal(getDefaultPathForUser(user), "/profile");
  }
});

test("Admin stays unrestricted, whichever field names the role", () => {
  assert.equal(hasModuleAccess({ roleName: "Admin" }, "accounting"), true);
  assert.equal(hasModuleAccess({ role: { name: "Admin", permissions: { modules: ["rent"] } } }, "accounting"), true);
});

test("route mapping covers nested pages, each with its own permission", () => {
  assert.equal(getModuleKeyForPath("/projects/board"), "projects");
  assert.equal(getModuleKeyForPath("/proposals/123/preview"), "proposals");
  assert.equal(getModuleKeyForPath("/clients/enquiries"), "faako-onboarding");
  assert.equal(getModuleKeyForPath("/clients/12"), "clients");
  assert.equal(getModuleKeyForPath("/finance/invoices"), "invoicing");
  assert.equal(getModuleKeyForPath("/finance"), "accounting");
  assert.equal(getModuleKeyForPath("/settings/users"), "user-control");
  assert.equal(getModuleKeyForPath("/settings"), "settings");
  assert.equal(getModuleKeyForPath("/system-health"), "system-health");
});

test("a module that is off leaves the menu but its address still explains why", () => {
  const admin = { role: { name: "Admin" }, disabledModules: ["rent"] };
  const tenant = { ...userWithModules(["rent"]), disabledModules: ["rent"] };
  assert.equal(hasModuleAccess(admin, "rent"), false);
  assert.equal(hasModuleAccess(admin, "accounting"), true);
  assert.equal(canAccessPath(admin, "/rent"), true);
  assert.equal(isModuleTurnedOff(tenant, "rent"), true);
  assert.equal(canAccessPath(tenant, "/dashboard"), true);
  // Turning a module off never opens anything to someone without access.
  assert.equal(canAccessPath({ ...userWithModules(["reports"]), disabledModules: ["rent"] }, "/rent"), false);
});
