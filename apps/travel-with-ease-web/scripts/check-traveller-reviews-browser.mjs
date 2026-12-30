// Traveller reviews row: real Astro homepage with the approved local content.
// Runs Chromium by default; set TWE_REVIEW_ENGINES=chromium,webkit to add WebKit.
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const playwright = require("@playwright/test");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), "twe-reviews-"));
const origin = process.env.TWE_TEST_WEB_ORIGIN || "http://127.0.0.1:4363";
const engines = (process.env.TWE_REVIEW_ENGINES || "chromium").split(",").map(name => name.trim()).filter(Boolean);
const widths = [375, 768, 1024, 1440];
assert.equal(new URL(origin).hostname, "127.0.0.1");

// The approved content has three reviews, which fit side by side on desktop.
// A copy of the page with six cards exercises the scrolling desktop row.
function withSixReviews(html) {
  const cards = html.match(/<article class="traveller-reviews__card"[\s\S]*?<\/article>/g) || [];
  const dots = html.match(/<button type="button" class="traveller-reviews__dot"[\s\S]*?<\/button>/g) || [];
  assert.equal(cards.length, 3, "The local homepage renders the three approved reviews");
  const extraCards = cards.map((card, index) => card
    .replace(/id="traveller-review-\d+"/, `id="traveller-review-${index + 4}"`)
    .replace(/Traveller review \d+ of \d+/, `Traveller review ${index + 4} of 6`));
  const extraDots = dots.map((dot, index) => dot
    .replace(/data-review-jump="\d+"/, `data-review-jump="${index + 3}"`)
    .replace(/Show review \d+/, `Show review ${index + 4}`)
    .replace(/ aria-current="true"/, ""));
  return html
    .replace(cards.at(-1), cards.at(-1) + extraCards.join(""))
    .replace(dots.at(-1), dots.at(-1) + extraDots.join(""))
    .replace('data-review-count="3"', 'data-review-count="6"');
}

async function openHome(browser, width, { javaScript = true, six = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", hasTouch: width < 768, javaScriptEnabled: javaScript });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!six || url.pathname !== "/" || route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    return route.fulfill({ response, body: withSixReviews(await response.text()) });
  });
  await page.goto(origin + "/", { waitUntil: "load", timeout: 180000 });
  const consent = page.getByRole("button", { name: "Essential only", exact: true });
  if (javaScript && await consent.isVisible().catch(() => false)) await consent.click();
  const section = page.locator("#traveller-reviews");
  await section.scrollIntoViewIfNeeded();
  if (javaScript) await page.waitForFunction(() => document.querySelector("#traveller-reviews")?.dataset.reviewOverflow);
  return { context, page, section, errors };
}

const measure = section => section.evaluate(node => {
  const track = node.querySelector("[data-traveller-reviews-track]");
  const frame = track.getBoundingClientRect();
  const visible = element => Boolean(element && element.getClientRects().length && getComputedStyle(element).display !== "none");
  return {
    display: getComputedStyle(track).display,
    overflow: track.scrollWidth > track.clientWidth + 1,
    scrollLeft: track.scrollLeft,
    range: track.scrollWidth - track.clientWidth,
    trackWidth: frame.width,
    trackHeight: frame.height,
    cards: [...track.querySelectorAll(".traveller-reviews__card")].map(card => {
      const box = card.getBoundingClientRect();
      return { left: box.left - frame.left, right: box.right - frame.left, width: box.width, height: box.height };
    }),
    stepsVisible: visible(node.querySelector(".traveller-reviews__steps")),
    dotsVisible: visible(node.querySelector(".traveller-reviews__pagination")),
    previousDisabled: node.querySelector('[data-review-step="-1"]')?.disabled,
    nextDisabled: node.querySelector('[data-review-step="1"]')?.disabled,
    activeDot: [...node.querySelectorAll(".traveller-reviews__dot")].findIndex(dot => dot.getAttribute("aria-current") === "true"),
    pageOverflow: document.documentElement.scrollWidth - innerWidth,
  };
});

async function waitForScroll(section, previous) {
  await section.page().waitForFunction(([before]) => {
    const track = document.querySelector("[data-traveller-reviews-track]");
    return Math.abs(track.scrollLeft - before) > 4;
  }, [previous], { timeout: 5000 });
  await section.page().waitForTimeout(150);
}

let server, logs = "";
const results = [];
try {
  if (!process.env.TWE_TEST_WEB_ORIGIN) {
    server = spawn(process.execPath, ["--input-type=module", "-e", 'import { dev } from "astro"; await dev({ root: process.cwd(), server: { host: "127.0.0.1", port: 4363 }, devToolbar: { enabled: false } });'], {
      cwd, detached: true, env: { ...process.env, PUBLIC_APP_ENV: "development", TWE_CONTENT_SNAPSHOT: "", ASTRO_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", chunk => { logs += chunk; });
    server.stderr.on("data", chunk => { logs += chunk; });
  }
  for (let i = 0; i < 180; i++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* owned server starting */ }
    if (i === 179) throw new Error(logs.slice(-2000));
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  for (const engine of engines) {
    const browser = await playwright[engine].launch({ headless: true, ...(engine === "chromium" && process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
    try {
      for (const width of widths) {
        // Approved content: a flex row (never a grid); controls only when the row scrolls.
        const { context, page, section, errors } = await openHome(browser, width);
        const state = await measure(section);
        assert.equal(state.display, "flex", `${engine} ${width}: the track is a row, not a grid`);
        assert.equal(state.cards.length, 3);
        assert.ok(state.pageOverflow <= 0, `${engine} ${width}: no sideways page scroll`);
        assert.equal(new Set(state.cards.map(card => Math.round(card.height))).size, 1, `${engine} ${width}: equal card heights`);
        assert.equal(state.stepsVisible, state.overflow, `${engine} ${width}: buttons only when the row scrolls`);
        assert.equal(state.dotsVisible, state.overflow, `${engine} ${width}: dots only when the row scrolls`);
        assert.equal(state.overflow, width < 901, `${engine} ${width}: three reviews scroll only up to 900px`);
        if (width >= 901) assert.ok(state.cards.every(card => card.right <= state.trackWidth + 1), "all three cards fit on desktop");
        await section.screenshot({ path: path.join(output, `${engine}-${width}-approved.png`) });
        if (state.overflow) {
          // Buttons and keyboard move one card; the last card can become current.
          assert.equal(state.previousDisabled, true);
          assert.equal(state.nextDisabled, false);
          await section.getByRole("button", { name: "Next reviews" }).click();
          await waitForScroll(section, state.scrollLeft);
          const stepped = await measure(section);
          assert.ok(Math.abs(stepped.scrollLeft - (state.cards[1].left - state.cards[0].left)) <= 4, `${engine} ${width}: Next moves one card`);
          assert.equal(stepped.previousDisabled, false);
          await section.locator("[data-traveller-reviews-track]").focus();
          await page.keyboard.press("ArrowRight");
          await waitForScroll(section, stepped.scrollLeft);
          const end = await measure(section);
          assert.equal(end.nextDisabled, true, `${engine} ${width}: Next is disabled at the end`);
          assert.equal(end.activeDot, 2, `${engine} ${width}: the last card becomes current`);
          await page.keyboard.press("ArrowLeft");
          await waitForScroll(section, end.scrollLeft);
          assert.equal((await measure(section)).nextDisabled, false);
          // A Read more button in an off-screen card brings its card fully into view.
          await section.locator("[data-traveller-reviews-track]").evaluate(track => { track.scrollLeft = 0; });
          await page.waitForTimeout(200);
          await section.locator("[data-traveller-reviews-track]").focus();
          // WebKit on macOS, like Safari by default, reaches buttons with Option+Tab.
          const tab = engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
          for (let i = 0; i < 3; i++) await page.keyboard.press(tab);
          await page.waitForFunction(() => {
            const track = document.querySelector("[data-traveller-reviews-track]").getBoundingClientRect();
            const card = document.querySelectorAll(".traveller-reviews__card")[2].getBoundingClientRect();
            return card.left >= track.left - 2 && card.right <= track.right + 2;
          }, null, { timeout: 5000 });
          // A pointer click on Read more in a partly visible card still opens the review.
          await section.locator("[data-traveller-reviews-track]").evaluate(track => { track.scrollLeft = 0; });
          await page.waitForTimeout(200);
          await section.locator(".traveller-reviews__card").nth(1).getByRole("button", { name: "Read more" }).click();
          const dialog = section.locator("dialog").nth(1);
          await playwright.expect(dialog).toBeVisible();
          await dialog.getByRole("button", { name: "Close", exact: true }).click();
          await playwright.expect(dialog).not.toBeVisible();
        }
        assert.deepEqual(errors, []);
        await context.close();

        // Without scripts every review is still in the HTML, and the row and
        // controls look the same as after the script measures (no layout shift).
        const plain = await openHome(browser, width, { javaScript: false });
        const before = await measure(plain.section);
        assert.equal(await plain.section.locator("blockquote").count(), 3);
        assert.equal(Math.round(before.trackHeight), Math.round(state.trackHeight), `${engine} ${width}: row height is stable when scripts load`);
        assert.equal(before.stepsVisible, state.stepsVisible, `${engine} ${width}: button visibility is stable when scripts load`);
        assert.equal(before.dotsVisible, state.dotsVisible, `${engine} ${width}: dot visibility is stable when scripts load`);
        await plain.context.close();

        if (width >= 1024) {
          // Six reviews on desktop: about three cards with a peek of the fourth.
          const wide = await openHome(browser, width, { six: true });
          const row = await measure(wide.section);
          assert.equal(row.cards.length, 6);
          assert.equal(row.overflow, true);
          assert.equal(row.stepsVisible, true);
          assert.equal(row.dotsVisible, true);
          const share = row.cards[0].width / row.trackWidth;
          assert.ok(share >= 0.29 && share <= 0.33, `${engine} ${width}: card is about 30% of the row (${share.toFixed(3)})`);
          const peek = row.cards[3];
          assert.ok(peek.left < row.trackWidth - 8 && peek.right > row.trackWidth, `${engine} ${width}: the fourth card peeks in`);
          await wide.section.screenshot({ path: path.join(output, `${engine}-${width}-six-reviews.png`) });
          for (let i = 0; i < 3; i++) {
            const at = (await measure(wide.section)).scrollLeft;
            await wide.section.getByRole("button", { name: "Next reviews" }).click();
            await waitForScroll(wide.section, at);
          }
          const last = await measure(wide.section);
          assert.equal(last.nextDisabled, true);
          assert.equal(last.activeDot, 5, `${engine} ${width}: the last card becomes current when several are visible`);
          await wide.section.getByRole("button", { name: "Show review 5" }).click();
          await wide.page.waitForTimeout(200);
          assert.equal((await measure(wide.section)).activeDot, 4, `${engine} ${width}: a chosen dot stays current while its card is visible`);
          assert.deepEqual(wide.errors, []);
          await wide.context.close();
        }
        results.push(`${engine} ${width}`);
      }
    } finally {
      await browser.close();
    }
  }
  console.log(JSON.stringify({ passed: true, checked: results, screenshots: output, scope: "Local Astro homepage with approved content; no provider requests" }));
} finally {
  if (server) { try { process.kill(-server.pid, "SIGTERM"); } catch { /* already closed */ } }
}
