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
      ["emoji icon (use the existing icon library)", /[\p{Emoji_Presentation}\u{1F300}-\u{1FAFF}\u2705\u274C\u26A0\u2713\u2192\u2197]|\uFE0F/gu],
    ]) {
      for (const match of source.matchAll(pattern)) {
        const line = source.slice(0, match.index).split("\n").length;
        failures.push(`${relative}:${line}: ${description}`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("DEV ERP uses the shared top-right expandable toast for transient module feedback", async () => {
  const [main, css, hook] = await Promise.all([
    readFile(path.join(srcRoot, "main.jsx"), "utf8"),
    readFile(path.join(srcRoot, "index.css"), "utf8"),
    readFile(path.join(srcRoot, "hooks/useTransientToast.js"), "utf8"),
  ]);
  assert.match(main, /@faako\/ui\/twe-feedback\.css/);
  assert.match(main, /toastPresentation="twe"/);
  assert.match(css, /\.ui-toast-viewport--twe \{\s*top: calc\(16px \+ env\(safe-area-inset-top, 0px\)\);\s*bottom: auto;/);
  assert.match(css, /\.ui-toast__copy \{\s*order: 1;\s*transform-origin: top right;/);
  assert.match(hook, /useToast\(\)/);

  const adopters = [
    "pages/Accounting/Accounting.jsx",
    "pages/Bookings/Bookings.jsx",
    "pages/FaakoOnboarding/FaakoOnboarding.jsx",
    "pages/Invoicing/Invoicing.jsx",
    "pages/Profile/Profile.jsx",
    "pages/Projects/ProjectTasksSection.jsx",
    "pages/Projects/ProjectTrelloSection.jsx",
    "pages/Projects/Projects.jsx",
    "pages/Rent/Rent.jsx",
    "pages/Reports/Reports.jsx",
    "pages/Settings/AlertSettings.jsx",
    "pages/UserControl/UserControl.jsx",
  ];
  for (const filename of adopters) {
    const source = await readFile(path.join(srcRoot, filename), "utf8");
    assert.match(source, /useTransientToast\(\{/, `${filename} must use shared transient feedback`);
  }
  const [paymentLinks, invoice, accounting] = await Promise.all(
    ["components/PaystackLinks.jsx", "pages/Invoicing/Invoicing.jsx", "pages/Accounting/Accounting.jsx"].map(file => readFile(path.join(srcRoot, file), "utf8"))
  );
  assert.doesNotMatch(invoice, /\{notice \? <div className="notice/);
  assert.doesNotMatch(accounting, /\{actionNotice \? \(\s*<div className="notice/);
  assert.doesNotMatch(paymentLinks, /AnimatedLoadingState/);
  assert.match(paymentLinks, /loading=\{busy === "more"\}/);
});

test("primary and danger actions keep their own colours instead of the older .button styles", async () => {
  // .button and .button-ghost replace the action's background while its label stays
  // light, so the text disappears. Only the matching .button-primary/.button-danger is safe.
  const files = await findUiSources(srcRoot);
  const failures = [];
  for (const filename of files) {
    const source = await readFile(filename, "utf8");
    for (const match of source.matchAll(/<ERP(Primary|Danger)Action\b[^>]*?className=(?:"([^"]*)"|\{`([^`]*)`\})/gs)) {
      const classes = (match[2] ?? match[3]).split(/\s+/);
      const matching = match[1] === "Primary" ? "button-primary" : "button-danger";
      if (classes.includes("button") && !classes.includes(matching)) {
        failures.push(`${path.relative(srcRoot, filename)}:${source.slice(0, match.index).split("\n").length} ERP${match[1]}Action "${classes.join(" ")}"`);
      }
    }
  }
  assert.deepEqual(failures, []);
});
