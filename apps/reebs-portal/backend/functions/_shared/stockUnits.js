// Stock units and the default low-stock level (RB-12, RB-17). Shared by the Stock
// API (inventory.js) and Settings (portal-settings.js) so both apply the same rules.
export const STOCK_UNIT_PATTERN = /^[a-z][a-z0-9 -]{0,23}$/;
export const DEFAULT_STOCK_UNITS = Object.freeze(["each", "pack", "set", "pair", "box", "roll", "bag", "metre"]);
export const DEFAULT_LOW_STOCK_LEVEL = 2;
export const MAX_LOW_STOCK_LEVEL = 10000;
export const MAX_STOCK_UNITS = 30;
export const STOCK_DEFAULTS_CONFIG_KEY = "portal.stockDefaults";

export const DEFAULT_STOCK_DEFAULTS = Object.freeze({
  lowStockLevel: DEFAULT_LOW_STOCK_LEVEL,
  units: DEFAULT_STOCK_UNITS,
});

export const normalizeStockUnit = (value) =>
  String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// Returns { value, error }. With strict, bad input is an error; otherwise each bad
// part falls back to its default, so a damaged stored value never breaks a page.
// "each" is always kept: it is the column default and every older item uses it.
export const sanitizeStockDefaults = (input, { strict = false } = {}) => {
  if (strict && !isPlainObject(input)) return { error: "Stock defaults must be an object." };
  const source = isPlainObject(input) ? input : {};

  let lowStockLevel = DEFAULT_LOW_STOCK_LEVEL;
  const level = Number(source.lowStockLevel);
  if (Number.isInteger(level) && level >= 0 && level <= MAX_LOW_STOCK_LEVEL) {
    lowStockLevel = level;
  } else if (strict) {
    return { error: `The low-stock level must be a whole number from 0 to ${MAX_LOW_STOCK_LEVEL}.` };
  }

  let units = [...DEFAULT_STOCK_UNITS];
  if (Array.isArray(source.units)) {
    const cleaned = [];
    for (const raw of source.units) {
      const unit = normalizeStockUnit(raw);
      if (!STOCK_UNIT_PATTERN.test(unit)) {
        if (strict) return { error: `"${String(raw).slice(0, 30)}" is not a unit. Use a short word such as each, pack or set.` };
        continue;
      }
      if (!cleaned.includes(unit)) cleaned.push(unit);
    }
    if (!cleaned.includes("each")) cleaned.unshift("each");
    if (cleaned.length > MAX_STOCK_UNITS) {
      if (strict) return { error: `Keep the list to ${MAX_STOCK_UNITS} units or fewer.` };
      cleaned.length = MAX_STOCK_UNITS;
    }
    units = cleaned;
  } else if (strict) {
    return { error: "Units must be a list." };
  }

  return { value: { lowStockLevel, units }, error: "" };
};

const parseStoredJson = (rawValue) => {
  if (typeof rawValue !== "string" || !rawValue.trim()) return {};
  try {
    const parsed = JSON.parse(rawValue);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const readStockDefaults = async (client, organizationId) => {
  const result = await client.query(
    `SELECT value FROM "systemConfig" WHERE "organizationId" = $1 AND key = $2 LIMIT 1`,
    [Number(organizationId), STOCK_DEFAULTS_CONFIG_KEY]
  );
  return sanitizeStockDefaults(parseStoredJson(result.rows[0]?.value)).value;
};
