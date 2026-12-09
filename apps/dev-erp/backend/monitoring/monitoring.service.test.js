import test from "node:test";
import assert from "node:assert/strict";
import { createMonitoringService } from "./monitoring.service.js";

test("detail reads include dependencies and history reads only the selected service", async () => {
  const registry = [
    { id: 1, key: "api", dependencies: ["database"] },
    { id: 2, key: "database", dependencies: ["network"] },
    { id: 3, key: "network", dependencies: [] },
    { id: 4, key: "unrelated", dependencies: [] },
  ];
  const queries = [];
  const repository = {
    findServiceById: async (id) => registry.find((entry) => entry.id === id),
    listServiceStatistics: async ({ range, now, keys }) => {
      queries.push({ range, now, keys });
      return registry.filter((entry) => !keys || keys.includes(entry.key)).map((entry) => ({
        ...entry, incidents: [],
        statistics: { status: entry.id === 3 ? "DOWN" : "HEALTHY", latencyMs: 25, latencyMetrics: { current: 25 }, uptimePercentage: 100, timeline: [] },
      }));
    },
  };
  const service = createMonitoringService({ registry, repository, options: {} });
  const detail = await service.getService(1, "24h");
  assert.equal(detail.effectiveStatus, "DEGRADED");
  assert.deepEqual(queries[0].keys, ["api", "database", "network"]);
  const history = await service.getHistory(1, "24h");
  assert.equal(history.serviceId, 1);
  assert.deepEqual(queries[1].keys, ["api"]);
  assert.equal(await service.getService(99, "24h"), null);
  assert.equal(queries.length, 2);
});


test("identical scheduled HTTP probes share a request but retain separate service records", async () => {
  let requests = 0;
  const records = [];
  const common = { enabled: true, checkType: "HTTP", runtimeTarget: "https://example.test/health", timeoutMs: 1000, retryCount: 0, expectedStatusCodes: [200] };
  const registry = [{ ...common, id: 1, key: "one" }, { ...common, id: 2, key: "two" }, { ...common, id: 3, key: "other-policy", timeoutMs: 2000 }];
  const repository = {
    findServiceByKey: async (key) => registry.find((entry) => entry.key === key),
    recordCheck: async (id, result) => { records.push(id); return { ...result, serviceId: id }; },
    getRecentChecks: async () => [{ status: "HEALTHY" }],
    findActiveIncident: async () => null,
  };
  const service = createMonitoringService({ registry, repository, options: { degradedLatencyMs: 1000, incidentFailureThreshold: 2, incidentRecoveryThreshold: 2 }, fetchImpl: async () => { requests += 1; return new Response(null, { status: 200 }); } });
  const probeCache = new Map();
  await Promise.all([service.runService("one", { probeCache }), service.runService("two", { probeCache }), service.runService("other-policy", { probeCache })]);
  assert.equal(requests, 2);
  assert.deepEqual(records.sort(), [1, 2, 3]);
  await service.runService("one");
  assert.equal(requests, 3);
  await service.runService("two", { probeCache: new Map() });
  assert.equal(requests, 4);
});
