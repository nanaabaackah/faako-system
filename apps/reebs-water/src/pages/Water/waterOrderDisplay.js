import { getWaterProduct } from "@faako/water-domain/waterProducts";

// Display names from Water Settings (RW-10), set by the Water workspace when
// its data loads. Keys, pack sizes and units stay in code.
let productNames = new Map();
export const setWaterProductNames = (products = []) => {
  productNames = new Map((products || []).filter((product) => product?.key && product?.name)
    .map((product) => [product.key, product.name]));
};

export const getWaterProductName = (key) => productNames.get(key) || getWaterProduct(key)?.name || null;

// The current product name, so every screen names a product the same way.
export const getLineProductName = (line) =>
  getWaterProductName(line?.productKey) || line?.productName || "Water";

export const describeOrderItems = (order) => (order?.lines || [])
  .map((line) => `${Number(line.quantity) || 0} × ${getLineProductName(line)}`)
  .join(", ");

// "24 Dec 2026"; a dash when there is no usable date.
export const formatWaterDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
