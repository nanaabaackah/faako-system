import assert from "node:assert/strict";
import test from "node:test";
import { MONEY_FORMAT_ERROR, toCents } from "./inventory.js";

test("RB-37: money fields are whole minor units, the way every portal caller sends them", () => {
  assert.equal(toCents(1250), 1250);
  assert.equal(toCents("1250"), 1250);
  assert.equal(toCents(12), 12, "a whole number is never multiplied by 100");
  assert.equal(toCents(0), 0);
  assert.equal(toCents(-5), 0);
});

test("RB-37: a decimal is refused instead of guessed as a major amount", () => {
  assert.ok(Number.isNaN(toCents(12.5)));
  assert.ok(Number.isNaN(toCents("12.50")));
  assert.match(MONEY_FORMAT_ERROR, /1250 for 12\.50/);
});

test("RB-37: an absent field stays absent", () => {
  assert.equal(toCents(undefined), null);
  assert.equal(toCents("not a number"), null);
});
