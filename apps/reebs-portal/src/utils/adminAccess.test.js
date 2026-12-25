import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessPortalPayments,
  canAccessPortalRoute,
  canAccessWaterPortalArea,
  getPortalAccessFallbackPath,
  getPortalEntryPath,
} from "./adminAccess.js";

test("Payments navigation matches the server-authorized operational roles", () => {
  // Manager, Warehouse and Driver are removed v1 roles whose labels read as Staff.
  for (const role of ["owner", "admin", "staff", "sales", "manager", "warehouse", "driver"]) {
    assert.equal(canAccessPortalPayments(role), true, `${role} should see Payments`);
    assert.equal(canAccessPortalRoute(role, "/admin/payments"), true);
  }
  for (const role of ["water", "unknown"]) {
    assert.equal(canAccessPortalPayments(role), false, `${role} should not see Payments`);
    assert.equal(canAccessPortalRoute(role, "/admin/payments"), false);
  }
});

test("Customer routes are for Owner, Admin and Staff, not Water-only users", () => {
  for (const path of ["/admin/crm", "/admin/customers"]) {
    for (const role of ["owner", "admin", "staff", "driver"]) {
      assert.equal(canAccessPortalRoute(role, path), true);
    }
    for (const role of ["water", "unknown"]) {
      assert.equal(canAccessPortalRoute(role, path), false);
    }
  }
});

test("Water access allows Owners, REEBS Admins and Water users only", () => {
  for (const role of ["owner", "admin", "water"]) {
    assert.equal(canAccessWaterPortalArea(role), true, `${role} should access Water`);
    assert.equal(canAccessPortalRoute(role, "/admin/water"), true);
  }
  for (const role of ["staff", "manager", "warehouse", "driver", "unknown"]) {
    assert.equal(canAccessWaterPortalArea(role), false, `${role} should not access Water`);
    assert.equal(canAccessPortalRoute(role, "/admin/water"), false);
  }
});

test("the standalone Water app uses its own origin and Water roles are redirected there", () => {
  assert.equal(getPortalEntryPath("water.reebspartythemes.com"), "https://water.reebspartythemes.com");
  assert.equal(getPortalEntryPath("WATER.REEBSPARTYTHEMES.COM"), "https://water.reebspartythemes.com");
  assert.equal(getPortalEntryPath("portal.reebspartythemes.com"), "/admin");
  assert.equal(getPortalEntryPath("portal.reebspartythemes.com", "water"), "https://water.reebspartythemes.com");
});

test("a leftover Driver label lands where Staff does, and unknown roles on their profile", () => {
  assert.equal(getPortalAccessFallbackPath("driver"), "/admin");
  assert.equal(getPortalAccessFallbackPath("staff"), "/admin");
  assert.equal(getPortalAccessFallbackPath("unknown"), "/admin/profile");
});
