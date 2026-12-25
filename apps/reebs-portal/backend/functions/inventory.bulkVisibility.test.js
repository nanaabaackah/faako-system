import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const { BULK_VISIBILITY_MAX_ITEMS, parseBulkVisibilityInput } = await import("./inventory.js");

const source = readFileSync(new URL("./inventory.js", import.meta.url), "utf8");
const bulkBlock = source.slice(
  source.indexOf('if (action === "set-website-visibility") {'),
  source.indexOf("const parsedId = Number(payload.id);", source.indexOf('if (action === "set-website-visibility") {'))
);

test("bulk visibility accepts a clear true/false and de-duplicates ids", () => {
  assert.deepEqual(parseBulkVisibilityInput({ showOnWebsite: true, ids: [3, "4", 3] }), {
    ids: [3, 4],
    showOnWebsite: true,
    error: "",
  });
  assert.equal(parseBulkVisibilityInput({ showOnWebsite: false, ids: [9] }).showOnWebsite, false);
});

test("bulk visibility refuses anything ambiguous", () => {
  for (const payload of [
    { ids: [1] },
    { showOnWebsite: "true", ids: [1] },
    { showOnWebsite: true },
    { showOnWebsite: true, ids: [] },
    { showOnWebsite: true, ids: [0] },
    { showOnWebsite: true, ids: [1.5] },
    { showOnWebsite: true, ids: ["abc"] },
    { showOnWebsite: true, ids: [{ id: 1 }] },
    { showOnWebsite: true, ids: Array.from({ length: BULK_VISIBILITY_MAX_ITEMS + 1 }, (_, i) => i + 1) },
  ]) {
    assert.ok(parseBulkVisibilityInput(payload).error, JSON.stringify(payload).slice(0, 60));
  }
});

test("bulk visibility is limited to editor roles, this organisation and live non-Water items", () => {
  assert.ok(bulkBlock.length > 0);
  assert.match(bulkBlock, /if \(!canEditInventoryDirectly\(authenticatedUser\.role\)\)/);
  assert.match(bulkBlock, /p\."organizationId" = \$1/);
  assert.match(bulkBlock, /"isArchived", false\) = false/);
  assert.match(bulkBlock, /"isDeleted", false\) = false/);
  assert.match(bulkBlock, /IS DISTINCT FROM \$2/);
  assert.match(bulkBlock, /\$\{CORE_INVENTORY_SCOPE_SQL\}/);
});

test("every changed item is audited inside the same transaction", () => {
  const audit = bulkBlock.indexOf("writeProductAudit(client");
  assert.ok(bulkBlock.indexOf('client.query("BEGIN")') < audit);
  assert.ok(audit < bulkBlock.indexOf('client.query("COMMIT")'));
  assert.match(bulkBlock, /ROLLBACK/);
  assert.match(bulkBlock, /bulk: true/);
});
