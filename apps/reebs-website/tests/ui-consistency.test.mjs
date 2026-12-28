import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("card and button arrows are icons, not → glyphs (UI-15)", () => {
  for (const path of [
    "src/components/home/HomeServicesSection.jsx",
    "src/components/home/HomeFeaturedRentalsSection.jsx",
    "src/components/home/HomeShopHighlightsSection.jsx",
    "src/components/home/HomeHeroSection.jsx",
    "src/views/Rentals/Rentals.jsx",
    "src/views/Shop/Shop.jsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /→/, path);
    assert.match(source, /icon=\{faArrowRight\}/, path);
  }
  assert.match(read("src/styles/global.css"), /\.cta-arrow-icon \{/);
});

test("one close icon: faTimes and faXmark are CloseCircle, like the portal (UI-10)", () => {
  const icons = read("src/icons/iconSet.js");
  assert.match(icons, /export const faTimes = CloseCircle;/);
  assert.match(icons, /export const faXmark = CloseCircle;/);
});
