import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { localTestServer } from "./local-test-server.mjs";

const server = await localTestServer();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});

try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const securityMessages = [];
  page.on("console", message => {
    if (/content security policy|refused to (?:execute|load|connect|apply)/i.test(message.text())) securityMessages.push(message.text());
  });
  await page.route("https://**/*", route => route.abort());
  const startedAt = Date.now();
  await page.goto(server.origin + "/", { waitUntil: "networkidle" });
  await page.locator(".home-hero img").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.fonts.status === "loaded" && [...document.images].filter(image => image.loading !== "lazy").every(image => image.complete));
  await page.waitForTimeout(250);
  const metrics = await page.evaluate(async () => {
    const observe = type => new Promise(resolve => {
      const entries = [];
      const observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
      observer.observe({ type, buffered: true });
      setTimeout(() => {
        observer.disconnect();
        resolve(entries);
      }, 100);
    });
    const [lcpEntries, layoutShifts, longTasks] = await Promise.all([
      observe("largest-contentful-paint"),
      observe("layout-shift"),
      observe("longtask"),
    ]);
    const navigation = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    return {
      lcp: lcpEntries.at(-1)?.startTime || 0,
      cls: layoutShifts.filter(entry => !entry.hadRecentInput).reduce((total, entry) => total + entry.value, 0),
      longTasks: longTasks.length,
      domContentLoaded: navigation.domContentLoadedEventEnd,
      load: navigation.loadEventEnd,
      transferBytes: resources.reduce((total, resource) => total + resource.transferSize, 0),
      requestCount: resources.length,
      measuredWallTime: performance.now(),
    };
  });
  metrics.wallClockMs = Date.now() - startedAt;
  metrics.cspViolations = securityMessages;

  assert.ok(metrics.lcp > 0 && metrics.lcp <= 2500, `mobile lab LCP ${metrics.lcp.toFixed(1)}ms exceeds 2500ms`);
  assert.ok(metrics.cls <= 0.1, `mobile lab CLS ${metrics.cls.toFixed(4)} exceeds 0.1`);
  assert.ok(metrics.longTasks <= 2, `mobile lab recorded ${metrics.longTasks} long tasks`);
  assert.deepEqual(metrics.cspViolations, [], "mobile trace must not record CSP violations");

  const report = {
    generatedAt: new Date().toISOString(),
    context: "local deterministic mobile lab trace; not field Core Web Vitals",
    viewport: { width: 390, height: 844, deviceScaleFactor: 3 },
    thresholds: { lcpMs: 2500, cls: 0.1, longTasks: 2 },
    metrics,
  };
  if (process.env.TTNGH_PERFORMANCE_REPORT) {
    await writeFile(process.env.TTNGH_PERFORMANCE_REPORT, `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
  await server.close();
}
