import { setTimeout as delay } from "node:timers/promises";

// One job at a time; the outbox remains authoritative for leases and retries.
export async function runNotificationLoop({
  tick,
  signal,
  wait = (ms, abortSignal) => delay(ms, undefined, { signal: abortSignal }),
}) {
  let idleDelay = 5000;
  while (!signal.aborted) {
    const attempted = await tick();
    if (signal.aborted) break;
    try {
      // Avoid a tight loop and respect the provider's ordinary request budget.
      if (attempted) idleDelay = 5000;
      await wait(attempted ? 600 : idleDelay, signal);
      if (!attempted) idleDelay = Math.min(idleDelay * 2, 30000);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
