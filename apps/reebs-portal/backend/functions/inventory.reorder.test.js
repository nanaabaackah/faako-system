import assert from "node:assert/strict";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const { parseReorderInput } = await import("./inventory.js");

test("RB-40: a missing or cleared reorder value is not provided, so an update keeps the stored one", () => {
  for (const value of [undefined, null, "", "   "]) {
    assert.deepEqual(parseReorderInput(value), { provided: false, invalid: false, value: null });
  }
});

test("RB-40: zero and positive reorder values are kept as whole numbers", () => {
  assert.deepEqual(parseReorderInput(0), { provided: true, invalid: false, value: 0 });
  assert.deepEqual(parseReorderInput("5"), { provided: true, invalid: false, value: 5 });
  assert.deepEqual(parseReorderInput(2.6), { provided: true, invalid: false, value: 3 });
});

test("RB-40: negative or non-numeric reorder values are rejected instead of silently clamped", () => {
  for (const value of [-1, "-3", "abc", Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(parseReorderInput(value).invalid, true, `value ${String(value)}`);
  }
});
