import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("every catalogue image exists in public/ (WEB-05)", () => {
  const catalogue = JSON.parse(read("src/content/public-catalogue.json"));
  const images = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      if ((key === "image" || key === "imageUrl") && typeof item === "string" && item.startsWith("/")) images.add(item);
      else walk(item);
    }
  };
  walk(catalogue);
  assert.ok(images.size > 0);
  const missing = [...images].filter((path) => !existsSync(new URL(`../public${decodeURI(path)}`, import.meta.url)));
  assert.deepEqual(missing, []);
});
