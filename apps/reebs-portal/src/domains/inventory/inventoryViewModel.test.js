import assert from "node:assert/strict";
import test from "node:test";
import {
  capitalizeWords,
  formatDate,
  formatDateTime,
  formatInventoryItemName,
  formatMoney,
  formatStockActivityMonth,
  formatStockMovementReason,
  formatStockStatus,
  getAvailableQuantity,
  getStockStatus,
  getVariantAvailableQty,
  getVariantParentStock,
  isLowStockItem,
} from "./inventoryViewModel.js";

test("derives available variant and parent quantities without counting inactive variants", () => {
  const variants = [
    { stockQty: 8, reservedQty: 3, status: "active" },
    { stockQty: 4, reservedQty: 0, status: "inactive" },
  ];

  assert.equal(getVariantAvailableQty(variants[0]), 5);
  assert.equal(getVariantParentStock(variants), 8);
});

test("keeps rental availability date-based instead of presenting sale stock", () => {
  const rental = {
    stock: 12,
    sourceCategoryCode: "RENTAL",
    availabilityMode: "DATE_BASED",
    reorderLevel: 20,
  };

  assert.equal(getAvailableQuantity(rental), null);
  assert.equal(isLowStockItem(rental), false);
});

test("uses the configured reorder level and keeps out-of-stock separate from low stock", () => {
  const item = { stock: 2, reorderLevel: 3 };
  assert.equal(isLowStockItem(item), true);
  assert.equal(getStockStatus(item), "low_stock");
  assert.equal(formatStockStatus(getStockStatus(item)), "Low stock");

  assert.equal(isLowStockItem({ ...item, stock: 0 }), false);
  assert.equal(getStockStatus({ ...item, stock: 0 }), "out_of_stock");
});

test("display names do not capitalise after an apostrophe (UI-04)", () => {
  assert.equal(capitalizeWords("men's clothing"), "Men's Clothing");
  assert.equal(capitalizeWords("7pk black men's socks"), "7pk Black Men's Socks");
  assert.equal(capitalizeWords("victoria's secret mist"), "Victoria's Secret Mist");
  assert.equal(capitalizeWords("leggings kept as-is"), "Leggings Kept As-Is");
  assert.equal(capitalizeWords("cups/plates (paper)"), "Cups/Plates (Paper)");
  assert.equal(capitalizeWords("XL kid’s shirt"), "XL Kid’s Shirt");
  assert.equal(formatInventoryItemName("", "Item"), "Item");
  assert.equal(formatInventoryItemName("  girl's vest "), "Girl's Vest");
});

test("item history shows reasons as words, never raw codes (UI-05)", () => {
  assert.equal(formatStockMovementReason("RECEIVE"), "Received");
  assert.equal(formatStockMovementReason("capacity_correction"), "Capacity change");
  assert.equal(formatStockMovementReason("MANUAL_ADJUSTMENT"), "Inventory adjustment");
  assert.equal(formatStockMovementReason(null), "Inventory adjustment");
});

test("cached Stock formatters give the same text as the per-call versions (PERF-02)", () => {
  const values = ["2026-12-28T10:05:00Z", "2026-01-03", 1767000000000];
  for (const value of values) {
    const date = new Date(value);
    assert.equal(
      formatDateTime(value),
      date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    );
    assert.equal(formatDate(value), date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }));
  }
  for (const empty of [null, "", "not a date"]) {
    assert.equal(formatDateTime(empty), "-");
    assert.equal(formatDate(empty), "-");
  }
  assert.equal(formatStockActivityMonth("2026-12"), "December 2026");
  assert.equal(formatStockActivityMonth("2026-13"), "2026-13");
  for (const [amount, currency] of [[1250.5, "GHS"], [0, "GHS"], [19.999, "GBP"]]) {
    assert.equal(
      formatMoney(amount, currency),
      new Intl.NumberFormat("en-GH", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount)
    );
  }
  assert.equal(formatMoney("abc"), "-");
  assert.equal(formatMoney(5, "NOT-A-CURRENCY"), "NOT-A-CURRENCY 5.00");
});
