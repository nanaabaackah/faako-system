import assert from "node:assert/strict";
import test from "node:test";
import { getAdminQuickActions } from "./adminQuickActions.js";

test("R6: links to switched-off modules are not offered", () => {
  const labels = getAdminQuickActions("owner").map((item) => item.label);
  assert.deepEqual(labels, ["Water"]);
  assert.deepEqual(getAdminQuickActions("staff").map((item) => item.label), []);
});
