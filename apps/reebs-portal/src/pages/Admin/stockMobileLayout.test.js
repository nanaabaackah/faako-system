import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stock = readFileSync(new URL("./Admin.jsx", import.meta.url), "utf8");
const responsive = readFileSync(new URL("./styles/AdminInventoryResponsive.css", import.meta.url), "utf8");

const adjustBlock = stock.slice(stock.indexOf("{activeItem && ("), stock.indexOf("export default Admin;"));

test("Adjust stock uses the shared drawer with pinned actions, like the editor (UI-01)", () => {
  assert.match(adjustBlock, /<ERPDrawer[\s\S]*className="inventory-adjust-drawer"/);
  assert.doesNotMatch(adjustBlock, /className="admin-modal"/);
  assert.match(adjustBlock, /footer=\{\(\s*<ERPActionBar/);
  assert.match(adjustBlock, /form="inventory-adjust-form"/);
  assert.match(adjustBlock, /<form id="inventory-adjust-form"/);
});

test("Adjust stock drops the helper text that repeats the labels (UI-13)", () => {
  assert.doesNotMatch(adjustBlock, /Choose Add or Remove, enter the number of items, then confirm\./);
  assert.doesNotMatch(adjustBlock, /Online - ready to submit/);
  assert.doesNotMatch(adjustBlock, /Enter the number of items added or removed\./);
  // Offline still says what happens to the adjustment.
  assert.match(adjustBlock, /\{!isOnline && \(\s*<ERPFormNotice tone="warning" title="Offline">/);
});

test("phones fold the Stock KPIs into one line and hide an empty approvals panel (UI-06)", () => {
  assert.match(stock, /\{isMobileView \? \(\s*<details className="inventory-kpi-disclosure">/);
  assert.match(stock, /\) : inventoryKpiPanel\}/);
  assert.match(stock, /canApproveInventoryEdits && \(!isMobileView \|\| editRequests\.length > 0\)/);
  assert.match(responsive, /\.inventory-scope-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});
