import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/ui.css", import.meta.url), "utf8");

test("shared buttons and dropdown glyphs use centered flex alignment", () => {
  assert.match(css, /\.ui-button\s*\{[\s\S]*?display: inline-flex;[\s\S]*?align-items: center;[\s\S]*?justify-content: center;/);
  assert.match(css, /\.ui-button svg,[\s\S]*?display: block;[\s\S]*?flex: 0 0 auto;/);
  assert.match(css, /\.ui-dropdown-field__caret\s*\{[\s\S]*?display: inline-flex;[\s\S]*?align-items: center;[\s\S]*?line-height: 0;/);
});
