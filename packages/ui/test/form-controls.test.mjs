import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("shared choice fields retain native semantics and mixed state", () => {
  const source = read("../src/components/ChoiceFields.tsx");
  assert.match(source, /inputRef\.current\.indeterminate = kind === "checkbox" && indeterminate/);
  assert.match(source, /htmlFor=\{fieldId\}/);
  assert.match(source, /aria-describedby=\{description\}/);
  assert.match(source, /role=\{kind === "switch" \? "switch"/);
  assert.match(source, /<fieldset/);
  assert.match(source, /<legend>\{legend\}/);
});

test("shared styles use semantic tokens, keyboard focus and forced-colors fallback", () => {
  const css = read("../src/form-controls.css");
  assert.match(css, /--sys-radius-sm/);
  assert.match(css, /--sys-accent-contrast/);
  assert.match(css, /:indeterminate/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /forced-colors:active/);
  assert.match(read("../src/index.ts"), /import "\.\/form-controls\.css"/);
});

test("shared ERP selection uses mixed native state and isolates row navigation", () => {
  const table = read("../src/components/ERPTable.tsx");
  assert.match(table, /indeterminate=\{partiallySelected\}/);
  assert.match(table, /data-label="Select" onClick=\{event => event\.stopPropagation\(\)\}/);
  assert.match(table, /onChange=\{\(\) => toggleRow\(row, rowIndex\)\}/);
});

test("value controls preserve native inputs and delegate upload and datetime behavior", () => {
  const fields = read("../src/components/ValueFields.tsx");
  for (const type of ["range", "number", "color", "file"]) assert.ok(fields.includes('type="' + type + '"'));
  assert.match(fields, /onCancelUpload/);
  assert.match(fields, /Number\.isFinite\(progress\)/);
  assert.match(fields, /<DateField/);
  assert.match(fields, /<TimeField/);
  assert.doesNotMatch(fields, /fetch\(|toISOString\(/);
});
