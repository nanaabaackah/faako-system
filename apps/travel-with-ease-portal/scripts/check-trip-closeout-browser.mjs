import { mockWorkspaceApi } from "../test/fixtures/browser-api.js";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const { chromium, expect } = require("@playwright/test");
const origin = process.env.TWE_TEST_PORTAL_ORIGIN || "http://127.0.0.1:5197";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const output = await mkdtemp(path.join(tmpdir(), "twe-trip-closeout-"));
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });

// Nothing on the page may scroll sideways.
const noSideways = async (page, label) => {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  assert.ok(scroll <= width, `${label}: page is ${scroll}px wide in a ${width}px window`);
};

try {
  for (const width of [375, 768, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 768, reducedMotion: "reduce" });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.message));
    await mockWorkspaceApi(page, { role: "owner", closeoutTrips: true });

    // The Owner summary link opens the Trips tab filtered to awaiting closeout.
    await page.goto(origin + "/?section=plans&lifecycle=awaiting_closeout");
    const tabs = page.getByRole("navigation", { name: "Travel Plans workspace" });
    // The first visit waits for the dev server to compile the workspace.
    await tabs.waitFor({ timeout: 60000 });
    await expect(tabs.getByRole("button", { name: "Trips", exact: true })).toHaveAttribute("aria-current", "page");
    const tripFilter = page.getByRole("button", { name: "Trip", exact: true });
    const chooseTrip = async name => { await tripFilter.click(); await page.getByRole("option", { name, exact: true }).click(); };
    await expect(tripFilter).toContainText("Awaiting closeout");
    const rows = page.locator(".travel-plan-list article");
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByText("Closeout overdue", { exact: true })).toBeVisible();
    await noSideways(page, `trips list ${width}`);
    await page.screenshot({ path: path.join(output, `trips-${width}.png`), fullPage: true });

    // Overdue filter narrows to the one past its automatic completion date.
    await chooseTrip("Closeout overdue");
    await expect(rows).toHaveCount(1);
    await chooseTrip("All trips");
    await expect(rows).toHaveCount(4);

    // Close out a finished trip with only warnings open.
    await page.getByRole("button", { name: /^Open Cape Town family trip, Closeout overdue$/ }).click();
    const closeout = page.getByRole("region", { name: "Trip closeout" });
    await expect(closeout).toBeVisible();
    const checklist = closeout.getByRole("list", { name: "Closeout checklist" });
    await expect(checklist.getByRole("listitem")).toHaveCount(9);
    await expect(checklist.getByRole("img", { name: "Check before completing" })).toHaveCount(2);
    await expect(checklist.getByRole("img", { name: "Done" })).toHaveCount(7);
    await noSideways(page, `closeout panel ${width}`);
    await closeout.screenshot({ path: path.join(output, `closeout-panel-${width}.png`) });
    await closeout.getByRole("button", { name: "Complete trip" }).click();
    const dialog = page.getByRole("dialog", { name: "Complete this trip?" });
    await expect(dialog.getByText("Still open", { exact: true })).toBeVisible();
    await dialog.getByLabel("Closeout note (optional)").fill("Everyone home safely.");
    await noSideways(page, `complete dialog ${width}`);
    await page.screenshot({ path: path.join(output, `complete-dialog-${width}.png`) });
    await dialog.getByRole("button", { name: "Complete trip" }).click();
    await expect(dialog).toBeHidden();
    await expect(closeout.getByText(/^Completed by .+ on /)).toBeVisible();
    await expect(page.getByText("Trip completed", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Everyone home safely.").first()).toBeVisible();

    // Reopening needs a reason.
    await closeout.getByRole("button", { name: "Reopen trip" }).click();
    const reopen = page.getByRole("dialog", { name: "Reopen this trip?" });
    await reopen.getByRole("button", { name: "Reopen trip" }).click();
    await expect(reopen.getByText("Give a reason.", { exact: true })).toBeVisible();
    await reopen.getByLabel("Reason").fill("Client sent new receipts.");
    await reopen.getByRole("button", { name: "Reopen trip" }).click();
    await expect(reopen).toBeHidden();
    await expect(closeout.getByRole("button", { name: "Complete trip" })).toBeVisible();
    await closeout.locator("summary", { hasText: "Closeout history" }).click();
    await expect(closeout.getByText("Trip reopened", { exact: true })).toBeVisible();

    // A blocking item needs an override reason.
    await page.goto(origin + "/?section=packs&plan=TP-A10000000006");
    const blocked = page.getByRole("region", { name: "Trip closeout" });
    await expect(blocked.getByRole("button", { name: "Complete trip" })).toBeVisible({ timeout: 30000 });
    await expect(blocked.getByRole("img", { name: "Blocks completion" })).toHaveCount(1);
    await blocked.getByRole("button", { name: "Complete trip" }).click();
    const override = page.getByRole("dialog", { name: "Complete this trip?" });
    await override.getByRole("button", { name: "Complete trip" }).click();
    await expect(override.getByText("Give a reason for each item you override.")).toBeVisible();
    await override.getByLabel("Reason to override: Travel pack emails sent").fill("Sent by WhatsApp instead.");
    await override.getByRole("button", { name: "Complete trip" }).click();
    await expect(override).toBeHidden();

    // Dashboard count card and attention group.
    await page.goto(origin + "/");
    await expect(page.getByRole("button", { name: "Open trips awaiting closeout" })).toBeVisible({ timeout: 30000 });
    await noSideways(page, `dashboard ${width}`);
    await page.screenshot({ path: path.join(output, `dashboard-${width}.png`), fullPage: true });

    if (width === 1440) {
      await page.goto(origin + "/?section=plans&lifecycle=completed");
      await page.getByRole("button", { name: "Closeout settings" }).click({ timeout: 30000 });
      const settings = page.getByRole("dialog", { name: "Trip closeout settings" });
      await expect(settings.getByText("Automatic completion is off", { exact: true })).toBeVisible();
      await settings.getByLabel("Days after the trip ends").fill("7");
      await settings.getByRole("button", { name: "Save settings" }).click();
      await expect(settings).toBeHidden();
      await expect(page.getByText("Closeout settings saved").first()).toBeVisible();
    }
    assert.deepEqual(errors, [], `page errors at ${width}`);
    await context.close();
  }

  // Editors see the checklist read-only.
  const context = await browser.newContext({ viewport: { width: 768, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await mockWorkspaceApi(page, { role: "editor", closeoutTrips: true });
  await page.goto(origin + "/?section=packs&plan=TP-A10000000005");
  const closeout = page.getByRole("region", { name: "Trip closeout" });
  await expect(closeout.getByText("Only an Owner or Superadmin can complete, reopen or cancel a trip.")).toBeVisible({ timeout: 60000 });
  await expect(closeout.getByRole("button")).toHaveCount(0);
  await page.goto(origin + "/?section=plans&lifecycle=awaiting_closeout");
  await expect(page.getByRole("button", { name: "Trips", exact: true })).toHaveAttribute("aria-current", "page", { timeout: 30000 });
  await expect(page.getByRole("button", { name: "Closeout settings" })).toHaveCount(0);
  await context.close();
  console.log(`Trip closeout browser check passed at 375, 768 and 1440 px. Screenshots: ${output}`);
} finally {
  await browser.close();
}
