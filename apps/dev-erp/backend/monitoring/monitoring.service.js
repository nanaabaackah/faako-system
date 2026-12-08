import { calculatePlatformHealth } from "./monitoring.aggregation.js";
import { resolveEffectiveStatuses } from "./monitoring.dependencies.js";
import { applyIncidentRules } from "./monitoring.incidents.js";
import { sanitizeCheckResult, toSafeService } from "./monitoring.security.js";
import { runDatabaseCheck } from "./checks/database.check.js";
import { runDnsCheck } from "./checks/dns.check.js";
import { runExternalCheck } from "./checks/external.check.js";
import { runHttpCheck } from "./checks/http.check.js";
import { runSslCheck } from "./checks/ssl.check.js";
import { runTcpCheck } from "./checks/tcp.check.js";
import { runWorkerCheck } from "./checks/worker.check.js";

const CHECKERS = { HTTP: runHttpCheck, DATABASE: runDatabaseCheck, DNS: runDnsCheck, SSL: runSslCheck, TCP: runTcpCheck, WORKER: runWorkerCheck, EXTERNAL: runExternalCheck };

const serializeIncident = (incident) => ({
  id: incident.id,
  serviceId: incident.serviceId,
  status: incident.status,
  severity: incident.severity,
  startedAt: incident.startedAt,
  acknowledgedAt: incident.acknowledgedAt,
  resolvedAt: incident.resolvedAt,
  failureCount: incident.failureCount,
  summary: incident.summary,
  service: incident.service,
});

export const createMonitoringService = ({ registry, options, repository, logger, queryFns = {}, fetchImpl = fetch, incidentResponse = null }) => {
  const runtimeByKey = new Map(registry.map((service) => [service.key, service]));

  // Coalesce only identical HTTP probe policies within one scheduler batch.
  // Each logical service still persists and evaluates its own check.
  const runProbe = async (definition) => {
    const checker = CHECKERS[definition.checkType];
    let result = sanitizeCheckResult({ status: "UNKNOWN", startedAt: new Date().toISOString(), completedAt: new Date().toISOString(), errorCode: "CHECKER_UNAVAILABLE", errorSummary: "The configured checker is unavailable." });
    let attempts = 0;
    if (checker) {
      do {
        result = await checker({
          target: definition.runtimeTarget,
          timeoutMs: definition.timeoutMs,
          method: definition.method || "GET",
          expectedStatusCodes: definition.expectedStatusCodes || [200],
          degradedLatencyMs: options.degradedLatencyMs,
          queryFns,
          fetchImpl,
        });
        attempts += 1;
      } while (result.status === "DOWN" && attempts <= definition.retryCount);
    }
    return { result, attempts };
  };

  const runService = async (serviceKey, { probeCache } = {}) => {
    const definition = runtimeByKey.get(serviceKey);
    if (!definition || !definition.enabled) return null;
    const persisted = await repository.findServiceByKey(serviceKey);
    if (!persisted) throw Object.assign(new Error("Monitoring service is not registered."), { code: "SERVICE_NOT_REGISTERED" });
    logger?.checkStarted(definition);
    const probeKey = probeCache && definition.checkType === "HTTP" && definition.runtimeTarget
      ? JSON.stringify([definition.runtimeTarget, definition.method || "GET", definition.timeoutMs, definition.retryCount, definition.expectedStatusCodes || [200], options.degradedLatencyMs])
      : null;
    let probe;
    if (probeKey) {
      probe = probeCache.get(probeKey);
      if (!probe) {
        probe = runProbe(definition);
        probeCache.set(probeKey, probe);
      }
    } else {
      probe = runProbe(definition);
    }
    const { result, attempts } = await probe;
    const check = await repository.recordCheck(persisted.id, result);
    const serviceContext = { ...persisted, critical: definition.critical };
    const maintenance = await incidentResponse?.getMaintenanceSuppression(serviceContext);
    let incident = null;
    if (maintenance?.suppressAlerts) {
      await incidentResponse.recordSuppressedCheck(serviceContext, check, maintenance);
    } else {
      // The alert engine owns healthy-check recovery when enabled so custom
      // thresholds can veto resolution and recovery counts are not incremented twice.
      if (!incidentResponse?.enabled || check.status !== "HEALTHY") {
        incident = await applyIncidentRules({ repository, service: serviceContext, result: check, options, logger });
      }
      const dependencyStatuses = definition.critical && definition.dependencies?.length ? await repository.getLatestStatusesByKeys(definition.dependencies) : [];
      const dependencyFailed = dependencyStatuses.some(({ status }) => ["DOWN", "DEGRADED"].includes(status));
      const uptimePercentage = incidentResponse?.enabled ? await repository.getRecentUptime(persisted.id, 288) : null;
      await incidentResponse?.processCheck({ service: serviceContext, check, incident, dependencyFailed, uptimePercentage });
    }
    logger?.checkCompleted(definition, result, Math.max(attempts - 1, 0));
    return check;
  };

  const buildViews = async (range = "24h", keys) => {
    const now = new Date();
    const models = await repository.listServiceStatistics({ range, now, keys });
    return resolveEffectiveStatuses(models.map((model) => ({
      ...toSafeService(model),
      ...model.statistics,
      dependencies: runtimeByKey.get(model.key)?.dependencies || [],
      incidents: model.incidents.map(serializeIncident),
    })));
  };

  return {
    syncRegistry: () => repository.syncRegistry(registry),
    runService,
    async runServiceById(id) {
      const model = await repository.findServiceById(id);
      return model ? runService(model.key) : null;
    },
    async getServices(range) { return buildViews(range); },
    async getSummary(range) {
      const services = await buildViews(range);
      const counts = services.reduce((result, service) => ({ ...result, [service.effectiveStatus]: (result[service.effectiveStatus] || 0) + 1 }), { HEALTHY: 0, DEGRADED: 0, DOWN: 0, UNKNOWN: 0 });
      return { ...calculatePlatformHealth(services), counts, activeIncidents: services.reduce((sum, service) => sum + service.incidents.filter((incident) => !["RESOLVED", "CLOSED"].includes(incident.status)).length, 0), services };
    },
    async getService(id, range) {
      const model = await repository.findServiceById(id);
      if (!model) return null;
      const keys = new Set();
      const visit = (key) => {
        if (keys.has(key)) return;
        keys.add(key);
        for (const dependency of runtimeByKey.get(key)?.dependencies || []) visit(dependency);
      };
      visit(model.key);
      return (await buildViews(range, [...keys])).find((service) => service.id === id) || null;
    },
    async getHistory(id, range) {
      const model = await repository.findServiceById(id);
      if (!model) return null;
      const service = (await buildViews(range, [model.key])).find((item) => item.id === id);
      return service ? { serviceId: id, range, timeline: service.timeline, latencyMetrics: service.latencyMetrics, uptimePercentage: service.uptimePercentage } : null;
    },
    listIncidents: (filters) => repository.listIncidents(filters).then((items) => items.map(serializeIncident)),
    listDependencies: () => repository.listDependencies(),
  };
};
