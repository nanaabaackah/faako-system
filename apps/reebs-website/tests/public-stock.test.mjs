import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  getPublicStockStatus,
  getPublicStockUnits,
  isPublicVariantInStock,
} from "../src/utils/publicStock.js";

test("R7: the stock status comes from the API status, then the snapshot, then an old count", () => {
  assert.equal(getPublicStockStatus({ stockStatus: "out-of-stock", quantity: 9 }), "out-of-stock");
  assert.equal(getPublicStockStatus({ stockStatus: "check-date" }), "check-date");
  assert.equal(getPublicStockStatus({ availability: "in-stock" }), "in-stock");
  assert.equal(getPublicStockStatus({ availability: "Unavailable", quantity: 0 }), "out-of-stock");
  assert.equal(getPublicStockStatus({ quantity: 3 }), "in-stock");
  assert.equal(getPublicStockStatus({}), "in-stock");
});

test("R7: units are 1 or 0, never a count", () => {
  assert.equal(getPublicStockUnits({ stockStatus: "in-stock" }), 1);
  assert.equal(getPublicStockUnits({ quantity: 40 }), 1);
  assert.equal(getPublicStockUnits({ stockStatus: "out-of-stock" }), 0);
  assert.equal(getPublicStockUnits({ stockStatus: "check-date" }), 1);
});

test("R7: variants read inStock, and old counts still work", () => {
  assert.equal(isPublicVariantInStock({ inStock: false, availableQty: 4 }), false);
  assert.equal(isPublicVariantInStock({ availableQty: 0 }), false);
  assert.equal(isPublicVariantInStock({ stockQty: 3, reservedQty: 3 }), false);
  assert.equal(isPublicVariantInStock({}), true);
});

test("R7: no snapshot SKU appears anywhere in the built website", () => {
  const snapshot = JSON.parse(
    readFileSync(new URL("../src/content/public-catalogue.json", import.meta.url), "utf8")
  );
  const skus = new Set(
    [...snapshot.rentals, ...snapshot.shop]
      .flatMap((item) => [item.sku, ...(item.variants || []).map((variant) => variant.sku)])
      .filter(Boolean)
      .map((sku) => String(sku).toUpperCase())
  );
  assert.ok(skus.size > 0, "the snapshot keeps SKUs for the production backfill");
  const dist = new URL("../dist/", import.meta.url);
  const found = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) walk(next);
      else if (/\.(html|js|json|txt|xml)$/.test(entry.name)) {
        for (const token of readFileSync(next, "utf8").toUpperCase().match(/[A-Z0-9]+(?:-[A-Z0-9]+)+/g) || []) {
          if (skus.has(token)) found.add(token);
        }
      }
    }
  };
  walk(dist);
  assert.deepEqual([...found].slice(0, 5), []);
});

test("R7: shop pages no longer print exact counts", () => {
  const shop = readFileSync(new URL("../src/views/Shop/Shop.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(shop, /left in stock`/);
  assert.doesNotMatch(shop, /\$\{optionQty\} left/);
});
