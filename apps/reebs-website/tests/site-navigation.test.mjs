import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const srcRoot = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path) => readFileSync(join(srcRoot, path), "utf8");
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );

test("R7: islands move between pages with a real navigation, not navigate()", () => {
  // The islands run in a MemoryRouter, so navigate() never leaves the page.
  const offenders = walk(srcRoot)
    .filter((file) => /\.(jsx?|tsx?)$/.test(file))
    .filter((file) => /\buseNavigate\b/.test(readFileSync(file, "utf8")))
    .map((file) => file.slice(srcRoot.length));
  assert.deepEqual(offenders, []);
});

test("R7: an email typed on the home page or footer reaches the contact form", () => {
  assert.match(read("views/Home/Home.jsx"), /rememberContactLeadEmail\(leadEmail\)/);
  assert.match(read("components/Footer/Footer.jsx"), /rememberContactLeadEmail\(leadEmail\)/);
  assert.match(read("components/ContactForm/ContactForm.jsx"), /takeContactLeadEmail\(\)/);
});

test("R7: rental cards are not buttons wrapping links", () => {
  const rentals = read("views/Rentals/Rentals.jsx");
  const card = rentals.slice(rentals.indexOf('className={`bubble-card rent-card'));
  const cardOpening = card.slice(0, card.indexOf(">"));
  assert.doesNotMatch(cardOpening, /role="button"|tabIndex/);
  assert.match(rentals, /className="catalogue-heading-link"\s+to=\{rentalPath\(item\)\}/);
});

test("R7: AppIcon takes components only, so unused icons stay out of the bundle", () => {
  assert.doesNotMatch(read("components/Icon/Icon.jsx"), /import \* as/);
});

test("R7: header search does not call keyword matches AI", () => {
  const navbar = read("components/Navbar/Navbar.jsx");
  assert.doesNotMatch(navbar, /AI Guide|AI_SEARCH|kind: 'ai'|Smart match/i);
});
