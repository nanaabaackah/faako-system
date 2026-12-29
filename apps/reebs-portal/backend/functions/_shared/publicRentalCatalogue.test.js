import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canFilterPublicRentals,
  publicRentalProductFilter,
  toPublicRentalRows,
} from "./publicRentalCatalogue.js";
import { PUBLIC_BOUNCY_CASTLE_FIELDS } from "../bouncy_castles.js";
import { PUBLIC_INDOOR_GAME_FIELDS } from "../indoor_games.js";
import { PUBLIC_MACHINE_FIELDS } from "../machines.js";

const PRIVATE = ["quantity", "stock", "sku", "piecesTotal", "piecesMissing", "notes", "status", "reservedQty"];

test("R7: the public rental filter needs Show on website and an active, live item", () => {
  const sql = publicRentalProductFilter("p");
  for (const part of [
    'p.id IS NOT NULL',
    'p."showOnWebsite" = true',
    'COALESCE(p."isActive", true) = true',
    'COALESCE(p."isArchived", false) = false',
    'COALESCE(p."isDeleted", false) = false',
  ]) {
    assert.ok(sql.includes(part), part);
  }
});

test("R7: public rental rows carry only allow-listed fields and a date-check status", () => {
  const rows = toPublicRentalRows(
    [{ id: 1, name: "Castle", quantity: 3, sku: "BOU-1", notes: "loose seam", piecesMissing: 2, image: "/a.png" }],
    ["id", "name", "image"]
  );
  assert.deepEqual(rows, [{ stockStatus: "check-date", id: 1, name: "Castle", image: "/a.png" }]);
});

test("R7: no endpoint's public field list names a count, SKU or staff note", () => {
  for (const fields of [PUBLIC_BOUNCY_CASTLE_FIELDS, PUBLIC_INDOOR_GAME_FIELDS, PUBLIC_MACHINE_FIELDS]) {
    for (const name of PRIVATE) assert.equal(fields.includes(name), false, name);
  }
});

test("R7: each rental endpoint applies the filter only to anonymous requests", () => {
  for (const file of ["bouncy_castles.js", "indoor_games.js", "machines.js"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /const isPublic = !\(await requireUser\(client, event\)\);/, file);
    assert.match(source, /isPublic \? toPublicRentalRows\(result\.rows, PUBLIC_[A-Z_]+_FIELDS\) : result\.rows/, file);
  }
});

test("R7: without the visibility columns the public list fails closed", () => {
  assert.equal(canFilterPublicRentals(new Set(["id", "isActive"])), false);
  assert.equal(
    canFilterPublicRentals(new Set(["id", "showOnWebsite", "isActive", "isArchived", "isDeleted"])),
    true
  );
});
