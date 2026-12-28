import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const publicFile = (path) => new URL(`../public${path}`, import.meta.url);

test("WEB-01: the logos and section backgrounds load as WebP, not the heavy originals", () => {
  assert.doesNotMatch(read("src/components/Navbar/Navbar.jsx"), /reebs_logo\.svg/);
  assert.match(read("src/components/Navbar/Navbar.jsx"), /src="\/imgs\/brand\/reebs_logo\.webp"/);
  assert.match(read("src/components/Footer/Footer.jsx"), /src="\/imgs\/brand\/reebs_logo2\.webp"/);
  assert.match(read("src/components/Footer/Footer.css"), /url\("\/imgs\/backgrounds\/49\.webp"\)/);
  assert.doesNotMatch(read("src/utils/itemMediaBackgrounds.js"), /\/imgs\/(shopbg|rentalbg)\/[^"]+\.png/);
  for (const [path, ref] of [
    ["src/views/Shop/Shop.css", "/imgs/backgrounds/29.webp"],
    ["src/views/Book/Book.css", "/imgs/backgrounds/44.webp"],
    ["src/views/Rentals/Rentals.css", "/imgs/backgrounds/setup2.webp"],
  ]) assert.ok(read(path).includes(ref), `${path} uses ${ref}`);
});

test("WEB-01: every WebP the site references exists and is light", () => {
  const sources = [
    "src/components/Navbar/Navbar.jsx", "src/components/Footer/Footer.jsx", "src/components/Footer/Footer.css",
    "src/utils/itemMediaBackgrounds.js", "src/views/Shop/Shop.css", "src/views/Book/Book.css",
    "src/views/Rentals/Rentals.css", "src/components/home/HomeHeroSection.jsx",
  ].map(read).join("\n");
  const refs = [...new Set(sources.match(/\/imgs\/[A-Za-z0-9_./-]+\.webp/g))];
  assert.ok(refs.length >= 17, `found ${refs.length}`);
  for (const ref of refs) {
    assert.ok(existsSync(publicFile(ref)), `${ref} exists`);
    assert.ok(statSync(publicFile(ref)).size < 250_000, `${ref} is under 250 KB`);
  }
});

test("WEB-01: the hero video is not in the server HTML; it loads only on wide screens without reduced motion or Save-Data", () => {
  const hero = read("src/components/home/HomeHeroSection.jsx");
  assert.match(hero, /poster="\/imgs\/moving\/background18-poster\.webp"/);
  assert.match(hero, /preload="none"/);
  assert.match(hero, /\{heroVideoEnabled && <source src="\/imgs\/moving\/background18\.mp4"/);
  const home = read("src/views/Home/Home.jsx");
  assert.match(home, /useState\(false\)/);
  assert.match(home, /matchMedia\("\(min-width: 721px\)"\)/);
  assert.match(home, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(home, /connection\?\.saveData/);
});
