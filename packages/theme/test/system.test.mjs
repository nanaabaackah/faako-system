import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const systemCss = await readFile(new URL("../src/system.css", import.meta.url), "utf8");

const canonicalSpacing = new Map([
  ["0", "0"],
  ["1", "4px"],
  ["2", "8px"],
  ["3", "12px"],
  ["4", "16px"],
  ["6", "24px"],
  ["8", "32px"],
  ["10", "40px"],
  ["12", "48px"],
  ["16", "64px"],
  ["20", "80px"],
  ["24", "96px"],
]);

test("exports the canonical Faako spacing scale", () => {
  for (const [token, value] of canonicalSpacing) {
    assert.match(systemCss, new RegExp(`--sys-space-${token}:\\s*${value};`));
  }
});

test("does not reintroduce the deprecated 20px spacing token", () => {
  assert.doesNotMatch(systemCss, /--sys-space-5\s*:/);
});

test("motion tokens are shared and switch off under reduced motion", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/system.css", import.meta.url), "utf8");
  for (const token of ["--sys-motion-fast", "--sys-motion-base", "--sys-motion-slow", "--sys-ease-standard", "--sys-hover-lift"]) {
    assert.match(css, new RegExp(`${token}:`), `${token} must be defined`);
  }
  const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
  assert.match(reduced, /--sys-motion-base: 0\.01ms/);
  assert.match(reduced, /--sys-hover-lift: 0/);
});
