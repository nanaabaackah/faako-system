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
    listServices: async ({ since, keys }) => {
      queries.push({ since, keys });
      return registry.filter((entry) => !keys || keys.includes(entry.key)).map((entry) => ({
        ...entry, incidents: [], checks: [{ status: entry.id === 3 ? "DOWN" : "HEALTHY", latencyMs: 25, startedAt: new Date(), completedAt: new Date() }],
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
