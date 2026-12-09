import {
  CATEGORY_WEIGHTS,
  HEALTH_SCORE_VALUES,
  STATUS_PRIORITY,
  TIMELINE_RANGES,
} from "./monitoring.constants.js";

export const aggregateTimeline = (checks = [], range = "24h", now = new Date()) => {
  const definition = TIMELINE_RANGES[range] || TIMELINE_RANGES["24h"];
  const endMs = now.getTime();
  const startMs = endMs - definition.durationMs;
  const buckets = Array.from({ length: definition.buckets }, (_, index) => ({
    index,
    startedAt: new Date(startMs + index * definition.bucketMs).toISOString(),
    completedAt: new Date(startMs + (index + 1) * definition.bucketMs).toISOString(),
    status: "UNKNOWN",
    latencyMs: null,
    httpStatus: null,
    incidentId: null,
    sampleCount: 0,
  }));

  // Keep one fixed-size accumulator per timeline bucket instead of retaining
  // arrays of historical check objects and separate latency arrays.
  const accumulators = Array.from({ length: buckets.length }, () => ({
    count: 0, latencyCount: 0, latencySum: 0, worst: null,
  }));
  for (const check of checks) {
    const time = new Date(check.startedAt).getTime();
    const index = Math.floor((time - startMs) / definition.bucketMs);
    if (!Number.isFinite(index) || index < 0 || index >= buckets.length) continue;
    const bucket = accumulators[index];
    bucket.count += 1;
    if (Number.isFinite(check.latencyMs)) {
      bucket.latencyCount += 1;
      bucket.latencySum += check.latencyMs;
    }
    if (!bucket.worst || STATUS_PRIORITY[check.status] > STATUS_PRIORITY[bucket.worst.status]) {
      bucket.worst = check;
    }
  }
  accumulators.forEach(({ count, latencyCount, latencySum, worst }, index) => {
    if (!worst) return;
    buckets[index] = {
      ...buckets[index],
      status: worst.status,
      latencyMs: latencyCount ? Math.round(latencySum / latencyCount) : null,
      httpStatus: worst.httpStatus ?? null,
      incidentId: worst.incidentId ?? null,
      sampleCount: count,
    };
  });
  return buckets;
};

export const calculateLatencyMetrics = (checks = []) => {
  const values = [];
  let sum = 0;
  let minimum = Infinity;
  let maximum = -Infinity;
  for (const check of checks) {
    const value = check.latencyMs;
    if (!Number.isFinite(value)) continue;
    values.push(value);
    sum += value;
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  const count = values.length;
  const current = values.at(-1) ?? null;
  const midpoint = Math.floor(count / 2);
  let olderSum = 0;
  let recentSum = 0;
  for (let index = 0; index < count; index += 1) {
    if (index < midpoint) olderSum += values[index];
    else recentSum += values[index];
  }
  const olderAverage = midpoint ? olderSum / midpoint : null;
  const recentAverage = count ? recentSum / (count - midpoint) : null;
  const trend = olderAverage === null || recentAverage === null ? "stable" : recentAverage > olderAverage * 1.1 ? "up" : recentAverage < olderAverage * 0.9 ? "down" : "stable";
  // Sorting this private array in place avoids a second full-size copy.
  values.sort((left, right) => left - right);
  return {
    current,
    minimum: count ? minimum : null,
    maximum: count ? maximum : null,
    average: count ? Math.round(sum / count) : null,
    p95: count ? values[Math.ceil(count * 0.95) - 1] : null,
    trend,
  };
};

export const calculateUptimePercentage = (checks = []) => {
  let configured = 0;
  let available = 0;
  for (const check of checks) {
    if (check.status === "UNKNOWN") continue;
    configured += 1;
    if (check.status === "HEALTHY" || check.status === "DEGRADED") available += 1;
  }
  return configured ? Math.round((available / configured) * 10000) / 100 : null;
};

export const calculatePlatformHealth = (services = []) => {
  const known = services.filter((service) => service.effectiveStatus !== "UNKNOWN");
  const categories = Object.keys(CATEGORY_WEIGHTS).map((category) => {
    const categoryServices = known.filter((service) => service.category === category);
    const serviceWeight = categoryServices.reduce((sum, service) => sum + (service.critical ? 1.5 : 1), 0);
    const score = serviceWeight ? categoryServices.reduce((sum, service) => (
      sum + (HEALTH_SCORE_VALUES[service.effectiveStatus] ?? 0) * (service.critical ? 1.5 : 1)
    ), 0) / serviceWeight : null;
    return { category, score };
  }).filter(({ score }) => score !== null);
  const totalWeight = categories.reduce((sum, { category }) => sum + CATEGORY_WEIGHTS[category], 0);
  const weightedScore = categories.reduce((sum, { category, score }) => sum + score * CATEGORY_WEIGHTS[category], 0);
  const coveragePercentage = services.length ? Math.round((known.length / services.length) * 100) : 0;
  const score = totalWeight ? Math.round(weightedScore / totalWeight) : null;
  return {
    score: coveragePercentage < 50 ? null : score,
    label: coveragePercentage < 50 ? "Insufficient coverage" : score >= 90 ? "Healthy" : score >= 60 ? "Degraded" : "Critical",
    coveragePercentage,
    knownServices: known.length,
    totalServices: services.length,
  };
};
