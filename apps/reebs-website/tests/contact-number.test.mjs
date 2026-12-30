import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  REEBS_PHONE_DISPLAY,
  REEBS_PHONE_HREF,
  REEBS_WHATSAPP_URL,
} from "../src/config/contact.js";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
// The two numbers the site used before 27 Dec 2026, in any spacing.
const OLD_NUMBERS = /24\s?4?\s?23\s?8\s?419|244\s?238\s?419|24\s?4?\s?78\s?1\s?819|244\s?781\s?819/;

test("the site uses one phone and WhatsApp number (owner, 27 Dec)", () => {
  assert.equal(REEBS_PHONE_DISPLAY, "+233 27 774 1943");
  assert.equal(REEBS_PHONE_HREF, "tel:+233277741943");
  assert.equal(REEBS_WHATSAPP_URL, "https://wa.me/233277741943");
});

test("no source file still holds an old number", () => {
  const offenders = walk(join(appRoot, "src"))
    .filter((file) => /\.(jsx?|astro|mjs|md|json|css)$/.test(file))
    .filter((file) => OLD_NUMBERS.test(readFileSync(file, "utf8")))
    .map((file) => file.slice(appRoot.length));
  assert.deepEqual(offenders, []);
});

test("built pages carry the new number and none of the old ones", { skip: !existsSync(join(appRoot, "dist")) }, () => {
  const pages = ["index.html", "contact/index.html", "faq/index.html", "terms/index.html"]
    .map((page) => join(appRoot, "dist", page))
    .filter(existsSync);
  assert.ok(pages.length >= 3, "expected the home, contact and FAQ pages in dist");
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    assert.doesNotMatch(html, OLD_NUMBERS, page);
  }
  const contact = readFileSync(join(appRoot, "dist", "contact", "index.html"), "utf8");
  assert.match(contact, /233277741943/);
});
