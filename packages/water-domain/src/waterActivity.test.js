import assert from "node:assert/strict";
import test from "node:test";
import { getWaterActivityGroup, presentWaterActivity } from "./waterActivity.js";

test("an activity entry keeps only what a person needs, never the raw metadata", () => {
  const entry = presentWaterActivity({
    id: "41", action: "WATER_COLLECTION_RECORDED", targetType: "waterSale", targetId: "12", userId: 3, userName: "Ama Owner",
    createdAt: new Date("2026-12-24T09:00:00.000Z"),
    metadata: { productKey: "gwater-15pk", amountCents: 8000, customerCreditCents: 2000, before: { unitCostAtSaleCents: 1500 } },
  });
  assert.deepEqual(entry, {
    id: 41, at: "2026-12-24T09:00:00.000Z", action: "WATER_COLLECTION_RECORDED", label: "Payment recorded",
    actor: "Ama Owner", target: "Order line #12", details: ["15pk Gwater", "GH₵80.00", "GH₵20.00 kept as credit"],
  });
});

test("settings, prices, moves and exports read as sentences", () => {
  const settings = presentWaterActivity({ action: "WATER_SETTINGS_UPDATED", actorLabel: "Owner", metadata: { changes: [
    { setting: "creditTermsDays", from: 14, to: 30 }, { setting: "paymentMethods.momo", from: true, to: false },
    { setting: "products.sachet-water-30pk.name", from: "30pcs sachet water", to: "Sachet bag" },
  ] } });
  assert.deepEqual(settings.details, ["Credit terms: 14 days → 30 days", "MoMo: on → off", "30pcs sachet water name: 30pcs sachet water → Sachet bag"]);
  const prices = presentWaterActivity({ action: "WATER_PRICES_UPDATED", metadata: { productKey: "gwater-15pk",
    changes: [{ priceType: "retail", previousPriceCents: 2700, newPriceCents: 2800 }, { priceType: "company", previousPriceCents: null, newPriceCents: 2500 }] } });
  assert.deepEqual(prices.details, ["15pk Gwater", "Retail price: GH₵27.00 → GH₵28.00", "Company price: not set → GH₵25.00"]);
  assert.equal(presentWaterActivity({ action: "WATER_PAYMENT_REALLOCATED", metadata: { reason: "Wrong order." } }).label, "Payment moved");
  const exported = presentWaterActivity({ action: "WATER_REPORT_EXPORTED", metadata: { report: "outstanding", includePhone: true } });
  assert.deepEqual(exported.details, ["Outstanding and ageing", "All dates", "with phone numbers"]);
  assert.equal(presentWaterActivity({ action: "WATER_SOMETHING_NEW" }).label, "something new");
  assert.equal(presentWaterActivity({ action: "WATER_SALE_CREATED" }).actor, "System");
});

test("activity types filter by Water action prefix only", () => {
  assert.deepEqual(getWaterActivityGroup("all").patterns, ["WATER\\_%"]);
  assert.ok(getWaterActivityGroup("payments").patterns.every((pattern) => pattern.startsWith("WATER\\_")));
  assert.equal(getWaterActivityGroup("profit"), null);
});
