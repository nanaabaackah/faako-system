import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const { DEFAULT_STOCK_UNIT, parseCatalogueFieldsInput } = await import("./inventory.js");

const source = readFileSync(new URL("./inventory.js", import.meta.url), "utf8");
const publicBlock = source.slice(
  source.indexOf("// Intentionally public: storefront inventory reads"),
  source.indexOf("if (!previewUser) {")
);

test("D1: the public catalogue lists only items marked Show on website", () => {
  assert.ok(publicBlock.length > 0);
  assert.match(publicBlock, /AND p\."showOnWebsite" = true/);
  assert.match(publicBlock, /"isArchived", false\) = false/);
});

test("RB-09/R7: public variants say only whether they are in stock: no quantity, reservations or reorder settings", () => {
  assert.match(publicBlock, /'inStock'/);
  for (const field of ["'availableQty'", "'stockQty'", "'reservedQty'", "'reorderLevel'", "'sku'"]) {
    assert.equal(publicBlock.includes(field), false, field);
  }
  for (const field of ["purchasePrice", "saleValue", "vendorId", "ownership", "lastUpdatedBy"]) {
    assert.equal(publicBlock.includes(field), false, field);
  }
});

test("catalogue fields are undefined when not sent, so an update keeps what is stored", () => {
  assert.deepEqual(parseCatalogueFieldsInput({ name: "Balloons" }), {
    showOnWebsite: undefined,
    unit: undefined,
    ownership: undefined,
    error: "",
  });
  assert.equal(DEFAULT_STOCK_UNIT, "each");
});

test("catalogue fields accept clear values and normalise the unit", () => {
  assert.deepEqual(parseCatalogueFieldsInput({ showOnWebsite: true, unit: "  Pack  of 6 ", ownership: "Outsourced" }), {
    showOnWebsite: true,
    unit: "pack of 6",
    ownership: "outsourced",
    error: "",
  });
  assert.equal(parseCatalogueFieldsInput({ showOnWebsite: false }).showOnWebsite, false);
});

test("catalogue fields reject anything ambiguous with a validation error", () => {
  for (const payload of [
    { showOnWebsite: "true" },
    { showOnWebsite: 1 },
    { unit: "" },
    { unit: "12" },
    { unit: "a very long unit name that goes on" },
    { unit: "<b>" },
    { ownership: "rented" },
    { ownership: "" },
  ]) {
    assert.ok(parseCatalogueFieldsInput(payload).error, JSON.stringify(payload));
  }
});
