import { getWaterProduct } from "@faako/water-domain/waterProducts";

// The catalogue name, so every screen names a product the same way.
export const getLineProductName = (line) =>
  getWaterProduct(line?.productKey)?.name || line?.productName || "Water";

export const describeOrderItems = (order) => (order?.lines || [])
  .map((line) => `${Number(line.quantity) || 0} × ${getLineProductName(line)}`)
  .join(", ");
