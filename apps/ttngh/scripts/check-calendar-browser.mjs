// Local-only browser QA for the CMS-driven month calendar.
// Run only against the explicit tests/fixtures/events-build.mjs local QA build:
// its synthetic events start on 2099-10-20, 21, 22 and 23 (10:00–12:00 UTC).
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { localTestServer } from "./local-test-server.mjs";
const html = await readFile(new URL("../dist/events/index.html", import.meta.url), "utf8");
assert.ok(html.includes("qa-event-0") && html.includes("noindex"), "Requires non-indexable fixture build");
const server = await localTestServer();
let browser;
const results = [];
try {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const external = [];
    // Keep QA offline, and record any attempt to reach a calendar service.
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === server.origin) return route.fallback();
      external.push(url.href);
      return route.abort();
    });
    await page.goto(server.origin + "/events?date=2099-10-20", { waitUntil: "domcontentloaded" });
    const essentials = page.getByRole("button", { name: "Essential only", exact: true });
    if (await essentials.isVisible()) await essentials.click();
    const calendar = page.locator("month-calendar");
    await calendar.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll("month-calendar [data-day]").length > 27);
    assert.equal(await calendar.locator(".month-placeholder").count(), 0);
    assert.match(await calendar.locator("[data-month-label]").innerText(), /October 2099/);
    assert.match(await calendar.locator("[data-month-status]").innerText(), /^4 events this month/);
    assert.equal(await calendar.locator('[data-has-events="true"]').count(), 4);
    const chosen = calendar.locator('[data-day="2099-10-20"]');
    assert.equal(await chosen.getAttribute("aria-pressed"), "true");
    assert.equal(await calendar.locator(".month-agenda-event").count(), 1);
    assert.equal(await calendar.locator(".month-agenda-event a").getAttribute("href"), "/events/qa-event-0");
    await calendar.screenshot({ path: "/tmp/ttngh-calendar-agenda-" + width + ".png" });
    await chosen.focus();
    await chosen.press("ArrowRight");
    assert.equal(await page.locator(":focus").getAttribute("data-day"), "2099-10-21");
    assert.match(await calendar.locator(".month-agenda").innerText(), /QA event 1/);
    await calendar.locator("[data-month-next]").click();
    assert.match(await calendar.locator("[data-month-label]").innerText(), /November 2099/);
    assert.match(await calendar.locator("[data-month-status]").innerText(), /No events/);
    await calendar.locator("[data-month-prev]").click();
    assert.match(await calendar.locator("[data-month-label]").innerText(), /October 2099/);
    await calendar.locator("[data-month-today]").click();
    assert.equal(await calendar.locator('[aria-current="date"]').getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('iframe[src*="calendar.google.com"]').count(), 0);
    assert.deepEqual(external.filter(url => /calendar/.test(url)), [], "no external calendar requests");
    const measurements = await page.evaluate(() => {
      const cal = document.querySelector("month-calendar"), button = cal.querySelector("[data-day]");
      const rect = button.getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth - innerWidth, calendarOverflow: cal.scrollWidth - cal.clientWidth, targetWidth: rect.width, targetHeight: rect.height };
    });
    assert.ok(measurements.overflow <= 1, JSON.stringify(measurements));
    assert.ok(measurements.calendarOverflow <= 1);
    assert.ok(measurements.targetWidth >= 24 && measurements.targetHeight >= 44);
    await calendar.screenshot({ path: "/tmp/ttngh-calendar-" + width + ".png" });
    results.push({ width, ...measurements });
    await context.close();
  }
  console.log(JSON.stringify({ passed: results }, null, 2));
} finally { await browser?.close(); await server.close(); }
