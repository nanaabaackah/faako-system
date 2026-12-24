import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("./migrations/20261224180000_stock_catalogue_fields/migration.sql", import.meta.url),
  "utf8"
);
const statements = migration.replace(/--.*$/gm, "");

test("R4.1 migration only adds columns, a check constraint and an index", () => {
  assert.match(statements, /ADD COLUMN IF NOT EXISTS "showOnWebsite" BOOLEAN NOT NULL DEFAULT false/);
  assert.match(statements, /ADD COLUMN IF NOT EXISTS "unit" TEXT NOT NULL DEFAULT 'each'/);
  assert.match(statements, /ADD COLUMN IF NOT EXISTS "ownership" TEXT NOT NULL DEFAULT 'owned'/);
  assert.match(statements, /CHECK \("ownership" IN \('owned', 'outsourced'\)\)/);
  assert.doesNotMatch(statements, /\b(DROP|TRUNCATE|DELETE)\b/i);
});

test("every item starts hidden from the website; visibility is a separate reviewed backfill", () => {
  assert.doesNotMatch(statements, /"showOnWebsite"\s*=\s*true/i);
});

test("the only data change marks today's outsourced items, and touches no stock, price or timestamp", () => {
  const updates = statements.match(/UPDATE\s+"\w+"/gi) || [];
  assert.deepEqual(updates, ['UPDATE "product"']);
  const update = statements.slice(statements.indexOf('UPDATE "product"'));
  assert.match(update, /SET "ownership" = 'outsourced'\s+WHERE/);
  assert.doesNotMatch(update, /\b(stock|price|"updatedAt"|"lastUpdatedAt"|"reservedQty")\s*=/i);
  // Same rule as the Stock page today: a supplier link or a primary supplier, never Water.
  assert.match(update, /"productVendorLink"/);
  assert.match(update, /COALESCE\(p\."vendorId", 0\) > 0/);
  assert.match(update, /<> 'WATER'/);
  assert.match(update, /"waterProductConfig"/);
});
