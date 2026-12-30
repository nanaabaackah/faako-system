import test from "node:test";
import assert from "node:assert/strict";
import {
  appendHealthSample,
  formatActivityStatus,
  formatGhs,
  getHealthUptime,
  normalizeHealthStatus,
} from "./dashboardViewModel.js";

test("dashboard money is presented in Ghana cedis from pesewas", () => {
  assert.match(formatGhs(12345), /123\.45/);
  assert.match(formatGhs(12345), /GH₵|GHS/);
});

test("health labels never rely on raw provider status", () => {
  assert.equal(normalizeHealthStatus("ready"), "operational");
  assert.equal(normalizeHealthStatus("unavailable"), "down");
  assert.equal(normalizeHealthStatus("unknown"), "degraded");
});

test("health history is bounded and calculates observed session uptime", () => {
  let samples = [];
  samples = appendHealthSample(samples, "ready", 2);
  samples = appendHealthSample(samples, "degraded", 2);
  samples = appendHealthSample(samples, "ready", 2);
  assert.deepEqual(samples, ["degraded", "operational"]);
  assert.equal(getHealthUptime(samples), 50);
});

test("R5: the valuation line only mentions cost when the server sent coverage", async () => {
  const { describeStockValuation } = await import("./dashboardViewModel.js");
  assert.equal(describeStockValuation({ basis: "selling", inStockItems: 882 }), "At selling price · 882 items in stock");
  assert.equal(describeStockValuation({ basis: "selling", inStockItems: 882, costedItems: 2 }),
    "At selling price · cost known for 2 of 882 items in stock");
  assert.equal(describeStockValuation({ basis: "cost", inStockItems: 1, costedItems: 1 }),
    "At cost · cost known for 1 of 1 item in stock");
});

test("activity statuses read as words (UI-05)", () => {
  assert.equal(formatActivityStatus("added"), "Added");
  assert.equal(formatActivityStatus("removed"), "Removed");
  assert.equal(formatActivityStatus("ready_for_pickup"), "Ready for pickup");
  assert.equal(formatActivityStatus(""), "");
  assert.equal(formatActivityStatus(null), "");
});
