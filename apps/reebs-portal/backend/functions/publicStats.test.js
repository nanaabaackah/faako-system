import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getReebsHandlerModule } from "../moduleGate.js";

const source = readFileSync(new URL("./publicStats.js", import.meta.url), "utf8");

test("RB-26: stats need a signed-in Owner or Admin and use their organisation", () => {
  assert.match(source, /await requireAdmin\(client, event/);
  assert.match(source, /const \{ organizationId \} = authResult;/);
  assert.doesNotMatch(source, /resolveConfiguredPublicOrganizationId/, "no anonymous public organisation");
  assert.doesNotMatch(source, /console\.error/, "uses the structured logger");
});

test("RB-26: stats stay behind the Reports module gate", () => {
  assert.equal(getReebsHandlerModule("publicStats"), "reports");
});
