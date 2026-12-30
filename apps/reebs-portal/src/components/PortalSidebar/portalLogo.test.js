import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

test("the sidebar and sign-in use the small WebP logo, not the 122 KB SVG", () => {
  // reebs_logo2.svg only wraps a base64 PNG; it stays for old links.
  for (const path of ["src/components/PortalSidebar/PortalSidebar.jsx", "src/app/AppShell.jsx"]) {
    const source = read(path);
    assert.match(source, /"\/imgs\/brand\/reebs_logo2\.webp"/, path);
    assert.doesNotMatch(source, /reebs_logo2\.svg/, path);
  }
  const size = statSync(new URL("../../../public/imgs/brand/reebs_logo2.webp", import.meta.url)).size;
  assert.ok(size < 20_000, `logo is ${size} bytes`);
});

test("the dark sidebar shows the REEBS logo, not the generic people icon", () => {
  const source = read("src/components/PortalSidebar/PortalSidebar.jsx");
  assert.doesNotMatch(source, /logo2-white\.svg/);
  assert.match(source, /const portalLogoSrc = REEBS_PORTAL_LOGO;/);
});
