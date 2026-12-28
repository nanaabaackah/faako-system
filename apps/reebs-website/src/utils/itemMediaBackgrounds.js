const SHOP_BG_ASSETS = [
  "/imgs/shopbg/img_1.webp",
  "/imgs/shopbg/img_2.webp",
  "/imgs/shopbg/img_3.webp",
  "/imgs/shopbg/img_4.webp",
  "/imgs/shopbg/img_5.webp",
  "/imgs/shopbg/img_6.webp",
  "/imgs/shopbg/img_7.webp",
];

const SHOP_CATEGORY_BG_MAP = {
  "party supplies": "/imgs/shopbg/img_1.webp",
  "kids toys": "/imgs/shopbg/img_2.webp",
  toys: "/imgs/shopbg/img_2.webp",
  "household supplies": "/imgs/shopbg/img_3.webp",
  "home supplies": "/imgs/shopbg/img_3.webp",
  stationery: "/imgs/shopbg/img_4.webp",
  "event supplies": "/imgs/shopbg/img_5.webp",
  "gift items": "/imgs/shopbg/img_6.webp",
  other: "/imgs/shopbg/img_7.webp",
  test: "/imgs/shopbg/img_7.webp",
};

const RENTAL_CATEGORY_BG_MAP = {
  "bouncy castles": "/imgs/rentalbg/img_1.webp",
  "kids rentals": "/imgs/rentalbg/img_2.webp",
  "indoor games": "/imgs/rentalbg/img_3.webp",
  setup: "/imgs/rentalbg/img_4.webp",
};

const hashString = (value = "") => {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
};

const normalizeCategoryKey = (value) => {
  if (value == null) return "";
  return String(value)
    .toLowerCase()
    .replace(/['`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
};

const getSourceCode = (item = {}) =>
  String((item != null ? item.sourceCategoryCode || item.sourcecategorycode : null) || "")
    .trim()
    .toLowerCase();

const getSku = (item = {}) =>
  String((item != null ? item.sku : null) || "")
    .trim()
    .toUpperCase();

const getItemName = (item = {}) =>
  (item != null ? item.name || item.productName : null) || "";

const getItemCategory = (item = {}) =>
  item.specificCategory ||
  item.specificcategory ||
  item.type ||
  item.category ||
  item.productCategory ||
  "";

const PLACEHOLDER_IMAGE = "/imgs/ui/placeholder.png";
const UNSAFE_MEDIA_SCHEME = /^(?:data|javascript|vbscript|file):/i;
const hasControlCharacters = (value = "") =>
  Array.from(String(value)).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
const HAS_UNSAFE_URL_CHARACTERS = /["'<>\\]/;
const ABSOLUTE_URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;
const HAS_FILE_EXTENSION = /\.[a-z0-9]{2,}(?:[?#].*)?$/i;

const normalizeCatalogRelativePath = (value) => {
  if (value == null) return "";
  const normalized = String(value)
    .trim()
    .replace(/\\/g, "/")
    .replace(/^public\//i, "");

  if (!normalized || normalized.startsWith("//")) return "";
  if (/^(?:\/|\.\.\/|\.\/)/.test(normalized)) {
    return encodeURI(normalized);
  }
  if (!HAS_FILE_EXTENSION.test(normalized)) return "";

  return encodeURI(`/${normalized.replace(/^\/+/, "")}`);
};

export const sanitizeCatalogMediaUrl = (value, fallback = PLACEHOLDER_IMAGE) => {
  const raw = value?.toString().trim().replace(/\\/g, "/") || "";
  if (!raw) return fallback;
  if (hasControlCharacters(raw) || HAS_UNSAFE_URL_CHARACTERS.test(raw)) {
    return fallback;
  }
  if (UNSAFE_MEDIA_SCHEME.test(raw)) {
    return fallback;
  }
  if (ABSOLUTE_URL_SCHEME.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (!["http:", "https:"].includes(parsed.protocol)) return fallback;
      return parsed.toString();
    } catch {
      return fallback;
    }
  }
  return normalizeCatalogRelativePath(raw) || fallback;
};

export const toCatalogCssImageValue = (value, fallback = PLACEHOLDER_IMAGE) => {
  const safeUrl = sanitizeCatalogMediaUrl(value, fallback);
  return safeUrl ? `url("${safeUrl}")` : "none";
};

export const createCatalogCssImageStyle = (
  value,
  cssVariableName = "--item-category-bg",
  fallback = PLACEHOLDER_IMAGE
) => ({
  [cssVariableName]: toCatalogCssImageValue(value, fallback),
});

const getFirstCatalogImage = (item = {}) => {
  const galleryImage = Array.isArray(item.images)
    ? item.images.find((value) => String(value || "").trim())
    : "";

  return galleryImage || item.image || item.imageUrl || item.image_url || item.productImage;
};

export const getCatalogItemImage = (item = {}) =>
  sanitizeCatalogMediaUrl(getFirstCatalogImage(item), PLACEHOLDER_IMAGE);

const hasCatalogMachineMeta = (item = {}) =>
  [item.power, item.footprint, item.output].some((value) => value !== undefined && value !== null && `${value}`.trim());

export const isCatalogMachineItem = (item = {}) => {
  const name = normalizeCategoryKey(getItemName(item));
  const category = normalizeCategoryKey(getItemCategory(item));

  if (!name && !category) return false;
  if (name.includes("machine")) return true;
  if (category.includes("machine")) return true;
  if (hasCatalogMachineMeta(item)) return true;

  return (
    name.includes("popcorn") ||
    name.includes("cotton candy") ||
    name.includes("snow cone") ||
    name.includes("snowcone") ||
    category.includes("popcorn") ||
    category.includes("cotton candy") ||
    category.includes("snow cone") ||
    category.includes("snowcone")
  );
};

const getShopCategoryKey = (item = {}) => {
  const key = normalizeCategoryKey(getItemCategory(item));
  if (!key) return "";

  if (["kids toys", "kid toys", "kids toy", "kid toy"].includes(key)) {
    return "kids toys";
  }
  if (["party supplies", "party supply"].includes(key)) {
    return "party supplies";
  }
  if (
    [
      "household supplies",
      "household supply",
      "household items",
      "household item",
      "home supplies",
      "home supply",
      "home items",
      "home item",
    ].includes(key)
  ) {
    return "household supplies";
  }
  if (["gift items", "gift item"].includes(key)) {
    return "gift items";
  }

  return key;
};

const getRentalCategoryKey = (item = {}) => {
  const category = normalizeCategoryKey(getItemCategory(item));
  const name = normalizeCategoryKey(getItemName(item));

  if (
    category.includes("bouncy") ||
    name.includes("bouncy") ||
    name.includes("bounce house") ||
    name.includes("castle")
  ) {
    return "bouncy castles";
  }
  if (
    category.includes("indoor") ||
    category.includes("board game") ||
    category.includes("jenga") ||
    name.includes("indoor game") ||
    name.includes("board game") ||
    name.includes("jenga")
  ) {
    return "indoor games";
  }
  if (category.includes("machine") || category.includes("setup")) {
    return "setup";
  }
  if (
    category.includes("kids") ||
    category.includes("kid") ||
    category.includes("rental") ||
    name.includes("popcorn") ||
    name.includes("snow cone") ||
    name.includes("snowcone") ||
    name.includes("cotton candy")
  ) {
    return "kids rentals";
  }

  return "";
};

const isRentalLikeItem = (item = {}) => {
  const source = getSourceCode(item);
  if (source) return source === "rental";
  if (getSku(item).startsWith("REN")) return true;
  return Boolean(getRentalCategoryKey(item));
};

const toDisplayTitleCase = (value = "") =>
  value
    .toString()
    .toLowerCase()
    .replace(/\b[a-z]/g, (match) => match.toUpperCase());

export const getCatalogItemDisplayName = (item = {}, fallback = "Item") => {
  const explicit = `${item?.displayName || ""}`.trim();
  if (explicit) return explicit;

  const raw = `${getItemName(item) || ""}`.trim();
  if (!raw) return fallback;

  const machineAdjusted =
    isCatalogMachineItem(item) && !normalizeCategoryKey(raw).includes("machine")
      ? `${raw} Machine`
      : raw;

  return isRentalLikeItem(item) ? machineAdjusted : toDisplayTitleCase(machineAdjusted);
};

export const getCatalogItemBackground = (item = {}) => {
  const image = getCatalogItemImage(item);

  if (isRentalLikeItem(item)) {
    const rentalCategoryKey = getRentalCategoryKey(item);
    return RENTAL_CATEGORY_BG_MAP[rentalCategoryKey] || image;
  }

  const shopCategoryKey = getShopCategoryKey(item);
  if (!shopCategoryKey) return image;
  if (SHOP_CATEGORY_BG_MAP[shopCategoryKey]) {
    return SHOP_CATEGORY_BG_MAP[shopCategoryKey];
  }

  const fallbackIndex =
    hashString(shopCategoryKey || getItemName(item) || "other") % SHOP_BG_ASSETS.length;
  return SHOP_BG_ASSETS[fallbackIndex];
};

export const getCatalogItemBackgroundStyle = (
  item = {},
  cssVariableName = "--item-category-bg"
) => createCatalogCssImageStyle(getCatalogItemBackground(item), cssVariableName);
