import test from "node:test";
import assert from "node:assert/strict";
import { startIncidentResponseScheduler } from "./alert.escalation.js";

test("incident response scheduler skips concurrent sweeps and permits restart after stopping", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const scheduler = startIncidentResponseScheduler({
    intervalMs: 60_000,
    sweep: async () => { calls += 1; await pending; },
  });
  try {
    const first = scheduler.tick();
    assert.equal(await scheduler.tick(), false);
    assert.equal(calls, 1);
    release();
    assert.equal(await first, true);
    assert.equal(await scheduler.tick(), true);
    assert.equal(calls, 2);
  } finally {
    release();
    scheduler.stop();
  }
  const next = startIncidentResponseScheduler({ intervalMs: 60_000, sweep: async () => {} });
  try {
    assert.notEqual(next, scheduler);
    assert.equal(await scheduler.tick(), false);
  } finally {
    next.stop();
  }
});
