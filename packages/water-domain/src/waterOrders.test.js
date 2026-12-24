import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateWaterOrderDiscount,
  buildWaterOrderPreview,
  resolveWaterLineUnitPrice,
  toWaterOrderRequestLines,
} from "./waterOrders.js";

const pricingByProduct = {
  "gwater-15pk": { retailPrice: 3000, bulkPrice: 2800, companyPrice: 2500, bulkThreshold: 10 },
  "sachet-water-30pk": { retailPrice: 1200, bulkPrice: 1100, companyPrice: 1000, bulkThreshold: 10 },
};

test("each line uses its own product's retail, bulk or company price", () => {
  assert.equal(resolveWaterLineUnitPrice(1, pricingByProduct["gwater-15pk"], "retail"), 3000);
  assert.equal(resolveWaterLineUnitPrice(10, pricingByProduct["gwater-15pk"], "retail"), 2800);
  assert.equal(resolveWaterLineUnitPrice(1, pricingByProduct["sachet-water-30pk"], "company"), 1000);
  assert.equal(resolveWaterLineUnitPrice(1, { retailPrice: null }, "retail"), null);
});

test("a mixed order totals every line: 1 sachet pack and 2 GWater packs is GH₵72.00", () => {
  const preview = buildWaterOrderPreview({
    pricingByProduct,
    lines: [{ productKey: "sachet-water-30pk", quantity: "1" }, { productKey: "gwater-15pk", quantity: "2" }],
  });
  assert.deepEqual(preview.lines.map((line) => line.total), [1200, 6000]);
  assert.equal(preview.total, 7200);
  assert.equal(preview.quantity, 3);
  assert.equal(preview.pricingConfigured, true);
  assert.equal(preview.complete, true);
});

test("an amount discount is split by line subtotal and always adds up", () => {
  assert.deepEqual(allocateWaterOrderDiscount(1000, [1200, 6000]), [167, 833]);
  assert.deepEqual(allocateWaterOrderDiscount(1, [100, 100, 100]), [1, 0, 0]);
  const preview = buildWaterOrderPreview({
    pricingByProduct, discountType: "amount", discountValue: "10.00",
    lines: [{ productKey: "sachet-water-30pk", quantity: 1 }, { productKey: "gwater-15pk", quantity: 2 }],
  });
  assert.equal(preview.discountAmount, 1000);
  assert.equal(preview.total, 6200);
  assert.deepEqual(toWaterOrderRequestLines(preview, { discountType: "amount", discountValue: "10.00" }), [
    { productKey: "sachet-water-30pk", quantity: 1, discountType: "amount", discountValue: "1.67" },
    { productKey: "gwater-15pk", quantity: 2, discountType: "amount", discountValue: "8.33" },
  ]);
});

test("a percent discount applies the same rate to every line, as the API calculates it", () => {
  const preview = buildWaterOrderPreview({
    pricingByProduct, discountType: "percent", discountValue: "5",
    lines: [{ productKey: "sachet-water-30pk", quantity: 1 }, { productKey: "gwater-15pk", quantity: 2 }],
  });
  assert.deepEqual(preview.lines.map((line) => line.discountAmount), [60, 300]);
  assert.deepEqual(toWaterOrderRequestLines(preview, { discountType: "percent", discountValue: "5" })
    .map((line) => [line.discountType, line.discountValue]), [["percent", "5"], ["percent", "5"]]);
});

test("a changed price is sent only when the operator may override prices", () => {
  const preview = buildWaterOrderPreview({
    pricingByProduct, lines: [{ productKey: "gwater-15pk", quantity: 1, unitPrice: "25.00" }],
  });
  assert.equal(preview.total, 2500);
  assert.deepEqual(toWaterOrderRequestLines(preview, { canOverridePrice: true }), [
    { productKey: "gwater-15pk", quantity: 1, unitPrice: "25.00" },
  ]);
  assert.deepEqual(toWaterOrderRequestLines(preview, { canOverridePrice: false }), [
    { productKey: "gwater-15pk", quantity: 1 },
  ]);
});

test("an incomplete or unpriced order is flagged before it is sent", () => {
  assert.equal(buildWaterOrderPreview({ pricingByProduct, lines: [] }).complete, false);
  assert.equal(buildWaterOrderPreview({ pricingByProduct, lines: [{ productKey: "gwater-15pk", quantity: "" }] }).complete, false);
  assert.equal(buildWaterOrderPreview({ pricingByProduct: {}, lines: [{ productKey: "gwater-15pk", quantity: 1 }] }).pricingConfigured, false);
});
