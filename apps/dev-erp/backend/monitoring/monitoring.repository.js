import { toPersistedRegistryService } from "./monitoring.registry.js";
import { sanitizeCheckResult, sanitizeMonitoringDetails } from "./monitoring.security.js";
import { readServiceStatistics } from "./monitoring.statistics.js";

export const createMonitoringRepository = ({ prisma }) => ({
  async syncRegistry(services) {
    const persisted = [];
    for (const service of services) {
      persisted.push(await prisma.monitoredService.upsert({
        where: { key: service.key },
        create: toPersistedRegistryService(service),
        update: toPersistedRegistryService(service),
      }));
    }
    const idByKey = new Map(persisted.map((service) => [service.key, service.id]));
    await prisma.serviceDependency.deleteMany({});
    const dependencies = services.flatMap((service) => (service.dependencies || []).map((dependencyKey) => ({
      serviceId: idByKey.get(service.key),
      dependsOnServiceId: idByKey.get(dependencyKey),
    }))).filter((dependency) => dependency.serviceId && dependency.dependsOnServiceId);
    if (dependencies.length) await prisma.serviceDependency.createMany({ data: dependencies, skipDuplicates: true });
    return persisted;
  },

  listServices({ since, keys } = {}) {
    if (!(since instanceof Date) || !Number.isFinite(since.getTime())) {
      throw new TypeError("Monitoring history requires a valid start date.");
    }
    return prisma.monitoredService.findMany({
      where: keys ? { key: { in: keys } } : undefined,
      orderBy: [{ category: "asc" }, { name: "asc" }],
      include: {
        checks: {
          where: { startedAt: { gte: since } },
          orderBy: [{ startedAt: "asc" }, { id: "asc" }],
          select: { status: true, latencyMs: true, httpStatus: true, startedAt: true, completedAt: true },
        },
        incidents: { orderBy: { startedAt: "desc" }, take: 10 },
      },
    });
  },

  async listServiceStatistics({ range = "24h", now = new Date(), keys } = {}) {
    const services = await prisma.monitoredService.findMany({
      where: keys ? { key: { in: keys } } : undefined,
      orderBy: [{ category: "asc" }, { name: "asc" }],
      include: { incidents: { orderBy: { startedAt: "desc" }, take: 10 } },
    });
    // Sequential reads bound the database's concurrent sort/aggregation work.
    const models = [];
    for (const service of services) {
      models.push({ ...service, statistics: await readServiceStatistics({ prisma, serviceId: service.id, range, now }) });
    }
    return models;
  },

  async getRecentUptime(serviceId, take = 288) {
    const limit = Math.min(1000, Math.max(1, Math.trunc(take) || 288));
    const [row] = await prisma.$queryRaw`
      SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('HEALTHY', 'DEGRADED')) /
        NULLIF(COUNT(*) FILTER (WHERE status <> 'UNKNOWN'), 0), 2)::double precision AS uptime
      FROM (SELECT status FROM "HealthCheck" WHERE "serviceId" = ${serviceId}::int
        ORDER BY "startedAt" DESC, id DESC LIMIT ${limit}) recent
    `;
    return row?.uptime ?? null;
  },

  // Manual checks need only the service identity, never its historical records.
  findServiceById(id) {
    return prisma.monitoredService.findUnique({ where: { id }, select: { id: true, key: true } });
  },

  findServiceByKey(key) {
    return prisma.monitoredService.findUnique({ where: { key } });
  },

  async getLatestStatusesByKeys(keys = []) {
    if (!keys.length) return [];
    // Prisma's nested relation take can load all matching checks before
    // applying the per-service limit. Use independent, index-backed LIMIT 1 reads.
    const services = await prisma.monitoredService.findMany({
      where: { key: { in: keys } },
      select: { id: true, key: true },
    });
    const statuses = [];
    for (const service of services) {
      const check = await prisma.healthCheck.findFirst({
        where: { serviceId: service.id },
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        select: { status: true },
      });
      statuses.push({ key: service.key, status: check?.status || "UNKNOWN" });
    }
    return statuses;
  },

  async recordCheck(serviceId, rawResult) {
    const result = sanitizeCheckResult(rawResult);
    return prisma.healthCheck.create({
      data: {
        serviceId,
        status: result.status,
        latencyMs: result.latencyMs,
        httpStatus: result.httpStatus,
        startedAt: new Date(result.startedAt),
        completedAt: new Date(result.completedAt),
        errorCode: result.errorCode,
        errorSummary: result.errorSummary,
        details: result.details,
      },
    });
  },

  getRecentChecks(serviceId, take = 10) {
    return prisma.healthCheck.findMany({ where: { serviceId }, orderBy: [{ startedAt: "desc" }, { id: "desc" }], take, select: { status: true } });
  },

  findActiveIncident(serviceId) {
    return prisma.monitoringIncident.findFirst({
      where: { serviceId, status: { in: ["OPEN", "ACKNOWLEDGED"] } },
      orderBy: { startedAt: "desc" },
    });
  },

  createIncident(data) {
    return prisma.monitoringIncident.create({ data: { ...data, metadata: sanitizeMonitoringDetails(data.metadata) } });
  },

  updateIncident(id, data) {
    return prisma.monitoringIncident.update({ where: { id }, data: { ...data, metadata: data.metadata ? sanitizeMonitoringDetails(data.metadata) : undefined } });
  },

  listIncidents({ serviceId = null, status = null, take = 100 } = {}) {
    return prisma.monitoringIncident.findMany({
      where: { ...(serviceId ? { serviceId } : {}), ...(status ? { status } : {}) },
      include: { service: { select: { id: true, key: true, name: true, category: true } } },
      orderBy: { startedAt: "desc" },
      take: Math.min(Math.max(take, 1), 200),
    });
  },

  listDependencies() {
    return prisma.serviceDependency.findMany({
      include: {
        service: { select: { id: true, key: true, name: true } },
        dependsOnService: { select: { id: true, key: true, name: true } },
      },
      orderBy: { id: "asc" },
    });
  },
});
