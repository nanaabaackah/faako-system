import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

test("R7: the home page opens without a popup over the banner (owner decision, 27 Dec 2026)", () => {
  const home = readFileSync(new URL("../src/views/Home/Home.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(home, /PopupModal/);
  assert.equal(existsSync(new URL("../src/components/PopupModal/PopupModal.jsx", import.meta.url)), false);
});
