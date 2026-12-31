import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSeedActionsAllowed,
  hasPermission,
  normalizeRole,
} from "./accessControl.js";

test("normalizeRole maps retired aliases onto supported roles", () => {
  assert.equal(normalizeRole("Viewer"), "staff");
  assert.equal(normalizeRole("custodian"), "staff");
  assert.equal(normalizeRole("sales"), "staff");
  // Removed in v1 (owner, 25 Dec 2026).
  assert.equal(normalizeRole("Manager"), "staff");
  assert.equal(normalizeRole("warehouse"), "staff");
  assert.equal(normalizeRole("Driver"), "staff");
});

test("hasPermission only grants scoped access to supported roles", () => {
  assert.equal(hasPermission({ role: "admin" }, "financials:read"), true);
  assert.equal(hasPermission({ role: "staff" }, "financials:read"), false);
  assert.equal(hasPermission({ role: "staff" }, "bookings:price_override"), false);
  // A removed role's old label gets Staff's permissions and nothing it used to have.
  assert.equal(hasPermission({ role: "manager" }, "financials:read"), false);
  assert.equal(hasPermission({ role: "manager" }, "bookings:price_override"), false);
  assert.equal(hasPermission({ role: "driver" }, "deliveries:write"), false);
});

test("only Owner, Admin and Water roles open Water", () => {
  assert.equal(hasPermission({ role: "manager" }, "water:read"), false);
  assert.equal(hasPermission({ role: "staff" }, "water:read"), false);
  assert.equal(hasPermission({ role: "water" }, "water:read"), true);
  assert.equal(hasPermission({ role: "water" }, "financials:read"), false);
});

test("assertSeedActionsAllowed blocks production even when SEED_ENABLED is true", () => {
  assert.throws(
    () =>
      assertSeedActionsAllowed({
        NODE_ENV: "production",
        SEED_ENABLED: "true",
      }),
    {
      message: "Seed actions are disabled in deployed environments.",
    }
  );
});

test("assertSeedActionsAllowed treats staging as a deployed environment", () => {
  assert.throws(
    () =>
      assertSeedActionsAllowed({
        APP_ENV: "staging",
        NODE_ENV: "production",
        SEED_ENABLED: "true",
      }),
    {
      message: "Seed actions are disabled in deployed environments.",
    }
  );
});

test("assertSeedActionsAllowed requires SEED_ENABLED outside production", () => {
  assert.throws(
    () =>
      assertSeedActionsAllowed({
        NODE_ENV: "development",
        SEED_ENABLED: "false",
      }),
    {
      message: "Seed actions are disabled. Set SEED_ENABLED=true to enable.",
    }
  );
});

test("only Owner and Admin can archive customers (D2, 30 Dec 2026)", () => {
  for (const role of ["owner", "admin"]) {
    assert.equal(hasPermission({ role }, "customers:archive"), true, role);
  }
  for (const role of ["staff", "water", "manager", "driver"]) {
    assert.equal(hasPermission({ role }, "customers:archive"), false, role);
  }
  assert.equal(hasPermission({ role: "staff" }, "customers:write"), true);
});
