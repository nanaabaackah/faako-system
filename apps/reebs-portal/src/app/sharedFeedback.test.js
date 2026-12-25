import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFileSync(path.join(srcDir, relativePath), "utf8");

const listSourceFiles = (directory) => readdirSync(directory).flatMap((name) => {
  const fullPath = path.join(directory, name);
  if (statSync(fullPath).isDirectory()) return listSourceFiles(fullPath);
  return /\.(jsx?|tsx?)$/.test(name) && !/\.test\./.test(name) ? [fullPath] : [];
});

// Browser dialogs remain only in pages switched off for v1.0.0 (see
// docs/apps/reebs/v1-module-policy.md) and in an editor no route reaches. They move
// to the shared confirm dialog when their module is rebuilt. Nothing may be added.
const NATIVE_DIALOG_ALLOWLIST = new Set([
  "pages/AdminAccounting/AdminAccounting.jsx",
  "pages/AdminBookings/AdminBookings.jsx",
  "pages/AdminCustomers/AdminCustomers.jsx",
  "pages/AdminInvoicing/AdminInvoicing.jsx",
  "pages/AdminMarketing/AdminMarketing.jsx",
  "pages/AdminRentals/AdminRentals.jsx",
  "pages/WebsiteTemplateEditor/WebsiteTemplateEditor.jsx",
]);
const NATIVE_DIALOG_PATTERN = /window\.(confirm|alert|prompt)\(|(?<![.\w])(confirm|alert|prompt)\(\s*[`"']/;

test("no portal page outside the v1 allow-list uses window.confirm, alert or prompt", () => {
  const offenders = listSourceFiles(srcDir)
    .map((file) => path.relative(srcDir, file).split(path.sep).join("/"))
    .filter((file) => !NATIVE_DIALOG_ALLOWLIST.has(file))
    .filter((file) => NATIVE_DIALOG_PATTERN.test(read(file)));
  assert.deepEqual(offenders, []);
});

test("every allow-listed page still exists, so the list cannot go stale", () => {
  for (const file of NATIVE_DIALOG_ALLOWLIST) {
    assert.doesNotThrow(() => read(file), file);
  }
});

test("the portal mounts the shared confirm dialog and the bottom-right toast provider", () => {
  const providers = read("app/AppProviders.jsx");
  assert.match(providers, /<UiSystemProvider appSystem=\{appSystem\}>/);
  assert.match(providers, /<ConfirmProvider>\{children\}<\/ConfirmProvider>/);
  assert.match(read("components/ConfirmProvider/ConfirmProvider.jsx"), /import \{ ERPConfirmDialog \} from "@faako\/ui";/);
  // On phones and tablets the quick-access bar is fixed to the bottom; toasts sit above it.
  assert.match(
    read("components/AdminBottomNav/AdminBottomNav.css"),
    /body:has\(\.reebs-quick-access\) \.ui-toast-viewport \{\s*bottom: calc\(5rem \+ env\(safe-area-inset-bottom\)\);/
  );
});

test("Stock shows its outcomes as toasts and keeps autosave quiet", () => {
  const stock = read("pages/Admin/Admin.jsx");
  assert.match(stock, /pushToast\(\{ tone: "success", title: "Stock updated", message: success \}\)/);
  assert.match(stock, /if \(!submitError \|\| activeItem\) return;/);
  assert.match(stock, /if \(!autosave\) setSuccess\(/);
  assert.doesNotMatch(stock, /title="Stock updated"/);
});
