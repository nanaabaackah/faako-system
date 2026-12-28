import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("../", import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), "utf8");

function cssFiles(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

test("the layout loads global.css once for every page", () => {
  assert.equal(read("src/index.css").trim(), '@import "./styles/global.css";');
  assert.match(read("src/layouts/BaseLayout.astro"), /import "\.\.\/index\.css";/);
});

test("views import public.css from the module, so it builds as one shared file", () => {
  // A CSS @import would copy public.css into each page's stylesheet instead.
  const views = ["About", "Book", "Cart", "Checkout", "Contact", "DeliveryPolicy", "FAQ", "Login",
    "PrivacyPolicy", "RefundPolicy", "RentalItem", "Rentals", "ResetPassword", "Shop", "TermsOfService"];
  for (const view of views) {
    const source = read(`src/views/${view}/${view}.jsx`);
    const shared = source.indexOf('import "../../styles/public.css";');
    assert.ok(shared >= 0, view);
    assert.ok(shared < source.indexOf(`import "./${view}.css";`), `${view}: public.css loads before the page CSS`);
  }
  // Home and the static catalogue pages never used public.css.
  assert.doesNotMatch(read("src/views/Home/Home.jsx"), /public\.css/);
});

test("no page or component stylesheet imports the shared CSS again", () => {
  // Each re-import copies the shared rules into that page's stylesheet.
  for (const path of [...cssFiles("src/views"), ...cssFiles("src/components"), "src/styles/public.css"]) {
    assert.doesNotMatch(read(path), /@import\s+["'][^"']*(global|public)\.css["']/, path);
  }
});
