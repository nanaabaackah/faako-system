import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/views/Shop/Shop.jsx", import.meta.url), "utf8");

test("Shop scrolls to the grid only when the category filter changes", () => {
  // Without the guard the effect ran when the island mounted and pulled every
  // visitor about 3,400 px past the hero about 1.5 s after load.
  const start = source.indexOf("const scrolledFilterRef = useRef(categoryFilter);");
  assert.ok(start > 0, "guard ref");
  const effect = source.slice(start, source.indexOf("}, [categoryFilter, pendingScrollTarget]);", start));
  assert.ok(
    effect.indexOf("if (scrolledFilterRef.current === categoryFilter) return;") <
      effect.indexOf("gridEl.scrollIntoView("),
  );
  assert.match(effect, /scrolledFilterRef\.current = categoryFilter;/);
});
