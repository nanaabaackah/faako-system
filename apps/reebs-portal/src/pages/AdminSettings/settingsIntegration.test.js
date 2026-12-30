import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canAccessPortalRoute } from "../../utils/adminAccess.js";

test("Settings access exposes isolated Water pricing without opening it to standard roles", () => {
  assert.equal(canAccessPortalRoute("owner", "/admin/settings"), true);
  assert.equal(canAccessPortalRoute("admin", "/admin/settings"), true);
  assert.equal(canAccessPortalRoute("water", "/admin/settings"), true);
  assert.equal(canAccessPortalRoute("staff", "/admin/settings"), false);
  assert.equal(canAccessPortalRoute("warehouse", "/admin/settings"), false);
  assert.equal(canAccessPortalRoute("driver", "/admin/settings"), false);
});

test("Settings contains no dead simple/advanced preference toggle", () => {
  const source = readFileSync(new URL("./AdminSettings.jsx", import.meta.url), "utf8");
  const workspaceSource = readFileSync(
    new URL("../AdminWorkspace/AdminWorkspace.jsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /advancedViewMode/);
  assert.doesNotMatch(source, /This sets which dashboard control view/);
  assert.doesNotMatch(workspaceSource, /reebs_admin_view_mode_/);
  assert.doesNotMatch(workspaceSource, /setAdminViewMode/);
});

test("Settings has no second way to add users; Users & Permissions is the only place (UI-03)", () => {
  const source = readFileSync(new URL("./AdminSettings.jsx", import.meta.url), "utf8");
  // The removed tab set an owner-chosen password; invitations replace it.
  assert.doesNotMatch(source, /User Management/);
  assert.doesNotMatch(source, /Initial password/);
  assert.doesNotMatch(source, /fetch\("\/api\/users"/);
  assert.doesNotMatch(source, /selectSettingsTab\("users"\)/);
  // Old links to ?tab=users still land somewhere useful.
  assert.match(source, /requestedTab === "users"[\s\S]{0,160}navigate\("\/admin\/roles", \{ replace: true \}\)/);
});
