import assert from "node:assert/strict";
import test from "node:test";
import { getAdminQuickActions } from "./adminQuickActions.js";

test("R6: links to switched-off modules are not offered", () => {
  const labels = getAdminQuickActions("owner").map((item) => item.label);
  // Suppliers is on from v1.1.0 (SH-01), for Owner and Admin only.
  assert.deepEqual(labels, ["Suppliers", "Water"]);
  assert.deepEqual(getAdminQuickActions("staff").map((item) => item.label), []);
});
