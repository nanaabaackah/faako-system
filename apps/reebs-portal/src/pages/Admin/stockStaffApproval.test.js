import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatDetailAutosaveStatus } from "../../domains/inventory/inventoryViewModel.js";

const stock = readFileSync(new URL("./Admin.jsx", import.meta.url), "utf8");

test("Staff edits are not autosaved, so one edit sends one approval request (UI-19)", () => {
  assert.match(stock, /const inventoryEditsNeedApproval = userRole === "staff";/);
  assert.match(stock, /const canAutosaveInventoryEdits = canSubmitInventoryEdits && !inventoryEditsNeedApproval;/);
  assert.match(stock, /if \(!detailForm \|\| !canAutosaveInventoryEdits \|\| detailSaving\) return undefined;/);
  assert.doesNotMatch(stock, /if \(!detailForm \|\| !canSubmitInventoryEdits \|\| detailSaving\)/);
});

test("the editor footer never says Autosave on next to Send for approval (UI-19)", () => {
  assert.equal(formatDetailAutosaveStatus("idle", null, { needsApproval: true }), "");
  assert.equal(formatDetailAutosaveStatus("manual-saving", null, { needsApproval: true }), "Sending...");
  assert.match(formatDetailAutosaveStatus("saved", "2026-12-28T10:05:00Z", { needsApproval: true }), /^Sent for approval \d{2} Dec 2026/);
  assert.equal(formatDetailAutosaveStatus("error", null, { needsApproval: true }), "Not sent");
  assert.equal(formatDetailAutosaveStatus("idle", null), "Autosave on");
  assert.equal(formatDetailAutosaveStatus("pending", null), "Autosave pending");
});

test("the editor opens without the role helper line, except for read-only roles (UI-13, UI-19)", () => {
  assert.doesNotMatch(stock, /Admins can update every editable field/);
  assert.doesNotMatch(stock, /Staff can edit the name, stock, price, and description/);
  assert.match(stock, /canSubmitInventoryEdits \? "" : "This item is read only for your role\."/);
});

test("Stock asks for suppliers only when the role may read them (UI-19)", () => {
  assert.match(stock, /const canReadSuppliers = isOwnerOrAdmin;/);
  assert.match(stock, /if \(canReadSuppliers\) loadVendors\(\);/);
  const access = readFileSync(new URL("../../../backend/functions/_shared/accessControl.js", import.meta.url), "utf8");
  const staff = access.slice(access.indexOf("staff: ["), access.indexOf("],", access.indexOf("staff: [")));
  assert.doesNotMatch(staff, /vendors:read/, "if Staff gains vendors:read, load suppliers for Staff too");
});
