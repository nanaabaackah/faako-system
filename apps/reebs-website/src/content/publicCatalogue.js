import catalogue from "./public-catalogue.json";

// SKUs are internal (owner decision, 27 Dec 2026). The committed snapshot still holds them
// because the production "Show on website" backfill matches on them, so they are removed
// here, before any page, island prop or structured data can carry them.
/**
 * @template {{ sku?: unknown, variants?: unknown }} T
 * @param {T} item
 * @returns {Omit<T, "sku">}
 */
const withoutSku = (item) => {
  const { sku: _sku, ...rest } = item;
  const variants = Array.isArray(item.variants) ? item.variants : [];
  return {
    ...rest,
    variants: variants.map(({ sku: _variantSku, ...variant }) => variant),
  };
};

export const publicRentals = Object.freeze((catalogue.rentals || []).map(withoutSku));
export const publicShopItems = Object.freeze((catalogue.shop || []).map(withoutSku));
export const publicCatalogueItems = Object.freeze([
  ...publicRentals,
  ...publicShopItems,
]);

export const getPublicCatalogueItem = (kind, slug) =>
  publicCatalogueItems.find(
    (item) => item.kind === kind && item.slug === String(slug || ""),
  ) || null;

export const getPublicCategoryItems = (kind, categorySlug) =>
  publicCatalogueItems.filter(
    (item) =>
      item.kind === kind
      && item.categorySlug === String(categorySlug || ""),
  );

export const getPublicCategories = (kind) =>
  Array.from(
    new Map(
      publicCatalogueItems
        .filter((item) => item.kind === kind)
        .map((item) => [
          item.categorySlug,
          {
            kind,
            slug: item.categorySlug,
            name: item.category,
            count: getPublicCategoryItems(kind, item.categorySlug).length,
          },
        ]),
    ).values(),
  ).sort((left, right) => left.name.localeCompare(right.name));
