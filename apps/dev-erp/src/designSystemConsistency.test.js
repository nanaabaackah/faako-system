import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

const srcRoot = fileURLToPath(new URL(".", import.meta.url));
const findUiSources = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const results = await Promise.all(entries.map(async (entry) => {
    const pathname = path.join(directory, entry.name);
    if (entry.isDirectory()) return findUiSources(pathname);
    if (!entry.isFile() || !/\.(jsx|tsx)$/.test(entry.name) || /\.test\./.test(entry.name)) return [];
    return [pathname];
  }));
  return results.flat();
};

test("DEV ERP uses Faako fields and icon components instead of native form popovers or emoji glyphs", async () => {
  const files = await findUiSources(srcRoot);
  const failures = [];
  for (const filename of files) {
    const source = await readFile(filename, "utf8");
    const relative = path.relative(srcRoot, filename);
    for (const [description, pattern] of [
      ["native select (use SelectField)", /<select\b/gi],
      ["native calendar/time picker (use DateField, MonthField, or TimeField)", /<input\b[^>]*\btype\s*=\s*["'](?:date|month|time|datetime-local)["']/gi],
      ["emoji icon (use the existing icon library)", /[\u{1F300}-\u{1FAFF}\u2705\u274C\u26A0\u2713\u2192]/gu],
    ]) {
      for (const match of source.matchAll(pattern)) {
        const line = source.slice(0, match.index).split("\n").length;
        failures.push(`${relative}:${line}: ${description}`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});


test("Dev ERP reuses the shared expandable TWE toast without duplicate finance banners", async () => {
  const [main, invoice, accounting, paymentLinks, css] = await Promise.all(
    ["main.jsx", "pages/Invoicing/Invoicing.jsx", "pages/Accounting/Accounting.jsx", "components/PaystackLinks.jsx", "index.css"].map(file => readFile(path.join(srcRoot, file), "utf8"))
  );
  assert.match(main, /@faako\/ui\/twe-feedback\.css/);
  assert.match(main, /toastPresentation="twe"/);
  for (const source of [invoice, accounting]) {
    assert.match(source, /useToast\(\)/);
    assert.match(source, /pushToast\(\{ id:/);
  }
  assert.doesNotMatch(invoice, /\{(?:!selectedInvoice && )?(?:notice|error) \? <div className="notice/);
  assert.doesNotMatch(accounting, /\{(?:actionNotice|error) \? \(\s*<div className="notice/);
  assert.doesNotMatch(paymentLinks, /AnimatedLoadingState/);
  assert.match(paymentLinks, /loading=\{busy === "more"\}/);
  assert.match(css, /:root \.ui-toast-viewport--twe \{\s*top: calc\(16px \+ env\(safe-area-inset-top, 0px\)\);\s*bottom: auto;/);
  assert.match(css, /\.ui-toast__copy \{\s*order: 1;\s*transform-origin: top right;/);
});
