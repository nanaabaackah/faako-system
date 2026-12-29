import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const srcDir = fileURLToPath(new URL("..", import.meta.url));

const listFiles = (dir, ext) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(path, ext);
    return entry.name.endsWith(ext) ? [path] : [];
  });

test("no stylesheet copies admin.css with a CSS @import (PERF-01)", () => {
  // A CSS @import inlines all of admin.css into that page's chunk. Importing it
  // from JavaScript lets Vite ship one shared copy.
  const offenders = listFiles(srcDir, ".css")
    .filter((path) => /@import\s+(url\()?["'][^"']*styles\/admin\.css["']/.test(readFileSync(path, "utf8")))
    .map((path) => relative(srcDir, path));
  assert.deepEqual(offenders, []);
});

test("the layout and every page that styles itself on admin.css import it from JavaScript", () => {
  const importers = listFiles(srcDir, ".jsx").filter((path) =>
    /^import\s+["'](\.\.\/)+styles\/admin\.css["'];?$/m.test(readFileSync(path, "utf8"))
  );
  const names = importers.map((path) => relative(srcDir, path));
  assert.ok(names.includes(join("components", "AdminBottomNav", "AdminBottomNav.jsx")));
  assert.ok(names.includes(join("pages", "Admin", "Admin.jsx")));
  assert.ok(names.includes(join("pages", "AdminSettings", "AdminSettings.jsx")));
  assert.ok(names.includes(join("pages", "AdminRoles", "AdminRoles.jsx")));
});
