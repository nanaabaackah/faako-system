import { mapWithConcurrency } from "./siteStatus.js";

const SCHEDULER_STATE_KEY = Symbol.for("faako.dev-erp.monitoring.scheduler");

export const createMonitoringScheduler = ({ services, monitoringService, options, logger, now = () => Date.now(), random = Math.random }) => {
  const state = { running: new Set(), lastRunAt: new Map(), timer: null, initialTimer: null, stopped: false, tickInFlight: false };

  const runDueChecks = async () => {
    if (state.stopped || state.tickInFlight) return 0;
    state.tickInFlight = true;
    try {
      const currentTime = now();
      const due = services.filter((service) => {
        if (!service.enabled || state.running.has(service.key)) return false;
        const lastRun = state.lastRunAt.get(service.key);
        return lastRun === undefined || currentTime - lastRun >= service.intervalSeconds * 1000;
      });
      const probeCache = new Map();
      await mapWithConcurrency(due, options.maxConcurrency, async (service) => {
        if (state.stopped) return null;
        state.running.add(service.key);
        state.lastRunAt.set(service.key, now());
        try {
          return await monitoringService.runService(service.key, { probeCache });
        } catch (error) {
          logger?.failure("monitoring.scheduler.check_failed", service, error);
          return null;
        } finally {
          state.running.delete(service.key);
        }
      });
      return due.length;
    } finally {
      state.tickInFlight = false;
    }
  };

  const start = () => {
    if (state.timer || state.stopped) return state;
    const jitterMs = Math.floor(random() * Math.min(options.schedulerTickMs, 5000));
    state.timer = setInterval(() => { void runDueChecks().catch((error) => logger?.failure("monitoring.scheduler.tick_failed", null, error)); }, options.schedulerTickMs);
    state.timer.unref?.();
    state.initialTimer = setTimeout(() => { state.initialTimer = null; void runDueChecks().catch((error) => logger?.failure("monitoring.scheduler.initial_failed", null, error)); }, jitterMs);
    state.initialTimer.unref?.();
    return state;
  };

  const stop = () => {
    state.stopped = true;
    if (state.timer) clearInterval(state.timer);
    if (state.initialTimer) clearTimeout(state.initialTimer);
    state.timer = null;
    state.initialTimer = null;
  };

  return { state, runDueChecks, start, stop };
};

export const startSingletonMonitoringScheduler = (config) => {
  const existing = globalThis[SCHEDULER_STATE_KEY];
  if (existing) return existing;
  const scheduler = createMonitoringScheduler(config);
  globalThis[SCHEDULER_STATE_KEY] = scheduler;
  scheduler.start();
  return scheduler;
};
