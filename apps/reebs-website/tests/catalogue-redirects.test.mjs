import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  MAX_STATIC_REDIRECTS,
  buildRedirectsFile,
  computeRetiredCataloguePaths,
} from "../scripts/catalogueRedirects.mjs";

const rental = (id, slug, categorySlug, legacyPaths = []) => ({
  id,
  kind: "rental",
  slug,
  path: `/rentals/${slug}`,
  legacyPaths,
  categorySlug,
});
const shopItem = (id, slug, categorySlug) => ({
  id,
  kind: "shop",
  slug,
  path: `/shop/${slug}`,
  legacyPaths: [],
  categorySlug,
});

const previous = {
  rentals: [
    rental(1, "castle-1", "bouncy-castles", ["/rentals/1"]),
    rental(2, "castle-2", "bouncy-castles", ["/rentals/2"]),
    rental(3, "popcorn-3", "machines", ["/rentals/3"]),
  ],
  shop: [shopItem(10, "balloons", "balloons"), shopItem(11, "plates", "tableware")],
};
const next = {
  rentals: [rental(1, "castle-1", "bouncy-castles", ["/rentals/1"])],
  shop: [shopItem(10, "balloons", "balloons")],
};

test("RB-46: a dropped item redirects to its category, or the section when the category is gone", () => {
  const redirects = computeRetiredCataloguePaths({ previous, next, retiredOn: "2026-12-27" });
  const byFrom = Object.fromEntries(redirects.map((entry) => [entry.from, entry.to]));
  assert.deepEqual(byFrom, {
    "/rentals/castle-2": "/rentals/category/bouncy-castles",
    "/rentals/2": "/rentals/category/bouncy-castles",
    "/rentals/popcorn-3": "/rentals",
    "/rentals/3": "/rentals",
    "/shop/plates": "/shop",
  });
  assert.ok(redirects.every((entry) => entry.retiredOn === "2026-12-27"));
  assert.ok(redirects.every((entry) => !("sku" in entry)));
});

test("RB-46: earlier redirects are kept, repointed, and dropped when the item returns", () => {
  const retired = [
    { from: "/shop/cups", to: "/shop/category/tableware", kind: "shop", categorySlug: "tableware", retiredOn: "2026-10-01" },
    { from: "/rentals/castle-1", to: "/rentals", kind: "rental", categorySlug: "bouncy-castles", retiredOn: "2026-10-01" },
  ];
  const redirects = computeRetiredCataloguePaths({ previous: next, next, retired, retiredOn: "2026-12-27" });
  assert.deepEqual(redirects, [
    { from: "/shop/cups", to: "/shop", kind: "shop", categorySlug: "tableware", retiredOn: "2026-10-01" },
  ]);
});

test("RB-46: catalogue redirects come before splat rules, and the 404 fallback comes last", () => {
  const base = [
    "/admin https://portal.example/ 302",
    "/admin/* https://portal.example/:splat 302",
    "/Shop /shop 301",
    "/Shop/* /shop/:splat 301",
    "/* /404.html 404",
  ].join("\n");
  const retired = [{ from: "/shop/plates", to: "/shop", kind: "shop" }];
  const { text, legacyCount, retiredCount } = buildRedirectsFile(base, next, retired);
  const lines = text.trim().split("\n");
  assert.equal(legacyCount, 1);
  assert.equal(retiredCount, 1);
  assert.equal(lines.at(-1), "/* /404.html 404");
  const firstSplat = lines.findIndex((line) => line.split(" ")[0].includes("*"));
  assert.ok(lines.indexOf("/rentals/1 /rentals/castle-1 301") < firstSplat);
  assert.ok(lines.indexOf("/shop/plates /shop 301") < firstSplat);
});

test("RB-46: a live page is never redirected and the static rule limit is enforced", () => {
  const live = [{ from: "/shop/balloons", to: "/shop", kind: "shop" }];
  assert.doesNotMatch(buildRedirectsFile("", next, live).text, /\/shop\/balloons/);
  const tooMany = Array.from({ length: MAX_STATIC_REDIRECTS + 1 }, (_, index) => ({
    from: `/shop/gone-${index}`,
    to: "/shop",
    kind: "shop",
  }));
  assert.throws(() => buildRedirectsFile("", next, tooMany), /Cloudflare allows 2000/);
});

test("RB-46: the committed redirect list and public _redirects are valid", () => {
  const retired = JSON.parse(
    readFileSync(new URL("../src/content/retired-catalogue-paths.json", import.meta.url), "utf8"),
  );
  assert.equal(retired.schemaVersion, 1);
  assert.ok(Array.isArray(retired.redirects));
  const base = readFileSync(new URL("../public/_redirects", import.meta.url), "utf8");
  assert.match(base, /^\/\* \/404\.html 404$/m, "repo convention, checked by hosting:check");
});
