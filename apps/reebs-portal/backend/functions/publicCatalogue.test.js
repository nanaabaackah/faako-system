import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PUBLIC_CATALOGUE_FIELDS, toPublicCatalogueItem } from "./inventory.js";

test("R7: the public catalogue item is an allow-list without SKU or quantities", () => {
  const item = toPublicCatalogueItem({
    id: 7,
    sku: "CAR-1",
    name: "Card",
    price: 25,
    quantity: 12,
    stock: 12,
    reorderLevel: 2,
    purchasePriceGhs: 9,
    stockStatus: "in-stock",
    specificCategory: "Cards",
    variants: [{ id: 1, sku: "CAR-1-R", variantName: "Red", stockQty: 4, reservedQty: 1, availableQty: 3, inStock: true }],
  });
  for (const name of ["sku", "quantity", "stock", "reorderLevel", "purchasePriceGhs"]) {
    assert.equal(Object.hasOwn(item, name), false, name);
  }
  assert.equal(item.stockStatus, "in-stock");
  assert.equal(item.category, "Cards");
  assert.deepEqual(item.variants, [{ id: 1, variantName: "Red", inStock: true }]);
  for (const name of PUBLIC_CATALOGUE_FIELDS) {
    assert.doesNotMatch(name, /sku|qty|quantity|stock$|cost|purchase|reorder/i, name);
  }
});

test("R7: the public query leaves out inactive items and selects no SKU or stock count", () => {
  const source = readFileSync(new URL("./inventory.js", import.meta.url), "utf8");
  const start = source.indexOf("// Intentionally public: storefront inventory reads");
  const end = source.indexOf("if (!previewUser)", start);
  const publicBlock = source.slice(start, end);
  assert.match(publicBlock, /COALESCE\(p\."isActive", true\) = true/);
  assert.match(publicBlock, /p\."showOnWebsite" = true/);
  assert.doesNotMatch(publicBlock, /p\.sku|v\.sku|p\.stock AS|availableQty|reservedQty"\)? AS/);
  assert.match(publicBlock, /\.map\(toPublicCatalogueItem\)/);
});
