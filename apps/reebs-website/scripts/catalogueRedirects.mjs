// Catalogue redirects for Cloudflare Pages.
//
// When a catalogue refresh drops an item (hidden in Stock, made inactive or
// archived), its page is no longer built. Its address is kept in
// src/content/retired-catalogue-paths.json and sent to its category page, or to
// /shop or /rentals when the category has gone too.
//
// Cloudflare applies the first matching rule and allows 2,000 static rules, which
// should come before splat rules. The repo's `/* /404.html 404` fallback (a Faako
// convention checked by scripts/check-cloudflare-railway-readiness.mjs) goes last,
// so it can never shadow a real redirect.

export const MAX_STATIC_REDIRECTS = 2000;

const SECTION_BY_KIND = { rental: "/rentals", shop: "/shop" };

const itemsOf = (snapshot) => [
  ...(Array.isArray(snapshot?.rentals) ? snapshot.rentals : []),
  ...(Array.isArray(snapshot?.shop) ? snapshot.shop : []),
];

const pathsOf = (item) =>
  [item?.path, ...(Array.isArray(item?.legacyPaths) ? item.legacyPaths : [])]
    .map((value) => String(value || "").trim())
    .filter((value) => value.startsWith("/"));

const sectionFor = (kind) => SECTION_BY_KIND[kind] || "/shop";

const categoryPathFor = (kind, categorySlug) =>
  `${sectionFor(kind)}/category/${String(categorySlug || "").trim()}`;

export const computeRetiredCataloguePaths = ({ previous, next, retired = [], retiredOn }) => {
  const nextItems = itemsOf(next);
  const livePaths = new Set(nextItems.flatMap(pathsOf));
  const liveCategoryPaths = new Set(
    nextItems
      .filter((item) => item?.categorySlug)
      .map((item) => categoryPathFor(item.kind, item.categorySlug)),
  );
  const targetFor = (kind, categorySlug) => {
    const categoryPath = categoryPathFor(kind, categorySlug);
    return categorySlug && liveCategoryPaths.has(categoryPath) ? categoryPath : sectionFor(kind);
  };

  const byFrom = new Map();
  for (const entry of Array.isArray(retired) ? retired : []) {
    const from = String(entry?.from || "").trim();
    // An item that is shown again gets its page back, so its redirect goes.
    if (!from.startsWith("/") || livePaths.has(from)) continue;
    byFrom.set(from, {
      from,
      to: targetFor(entry.kind, entry.categorySlug),
      kind: entry.kind === "rental" ? "rental" : "shop",
      categorySlug: String(entry.categorySlug || ""),
      retiredOn: String(entry.retiredOn || retiredOn || ""),
    });
  }

  for (const item of itemsOf(previous)) {
    for (const from of pathsOf(item)) {
      if (livePaths.has(from) || byFrom.has(from)) continue;
      byFrom.set(from, {
        from,
        to: targetFor(item.kind, item.categorySlug),
        kind: item.kind === "rental" ? "rental" : "shop",
        categorySlug: String(item.categorySlug || ""),
        retiredOn: String(retiredOn || ""),
      });
    }
  }

  return [...byFrom.values()].sort((left, right) => left.from.localeCompare(right.from));
};

const isDynamicRule = (line) => {
  const source = line.split(/\s+/)[0] || "";
  return source.includes("*") || /\/:[A-Za-z]/.test(source);
};

const isCatchAllRule = (line) => /^\/\*\s/.test(line);

export const buildRedirectsFile = (baseText, catalogue, retired = []) => {
  const baseLines = String(baseText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const catchAll = baseLines.filter(isCatchAllRule);
  const ruleLines = baseLines.filter((line) => !isCatchAllRule(line));
  const baseStatic = ruleLines.filter((line) => !isDynamicRule(line));
  const baseDynamic = ruleLines.filter(isDynamicRule);

  const livePaths = new Set(itemsOf(catalogue).flatMap(pathsOf));
  const legacy = (Array.isArray(catalogue?.rentals) ? catalogue.rentals : [])
    .flatMap((item) =>
      (item.legacyPaths || [])
        .filter((legacyPath) => legacyPath !== item.path)
        .map((legacyPath) => `${legacyPath} ${item.path} 301`),
    );
  const retiredRules = (Array.isArray(retired) ? retired : [])
    .filter((entry) => entry?.from && entry?.to && !livePaths.has(entry.from))
    .map((entry) => `${entry.from} ${entry.to} 301`);

  const seen = new Set(baseStatic.map((line) => line.split(/\s+/)[0]));
  const catalogueRules = [];
  for (const rule of [...legacy, ...retiredRules].sort((left, right) => left.localeCompare(right))) {
    const source = rule.split(/\s+/)[0];
    if (seen.has(source)) continue;
    seen.add(source);
    catalogueRules.push(rule);
  }

  const staticCount = baseStatic.length + catalogueRules.length;
  if (staticCount > MAX_STATIC_REDIRECTS) {
    throw new Error(
      `_redirects would hold ${staticCount} static rules; Cloudflare allows ${MAX_STATIC_REDIRECTS}. `
        + "Prune old entries in src/content/retired-catalogue-paths.json.",
    );
  }

  return {
    text: `${[...baseStatic, ...catalogueRules, ...baseDynamic, ...catchAll].join("\n")}\n`,
    legacyCount: legacy.length,
    retiredCount: retiredRules.length,
  };
};
