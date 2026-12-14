import { navigateWorkspace } from "./navigate-workspace.mjs";
import { mockWorkspaceApi } from "../test/fixtures/browser-api.js";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(
  new URL("../../stroane-web/package.json", import.meta.url),
);
const { chromium, expect } = require("@playwright/test");
const origin = process.env.TWE_TEST_PORTAL_ORIGIN || "http://127.0.0.1:5197";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const output = await mkdtemp(path.join(tmpdir(), "twe-cms-management-"));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {}),
});
try {
  for (const width of [320, 390, 600, 768, 1024, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      hasTouch: width < 768,
      reducedMotion: "reduce",
    });
    const page = await context.newPage(),
      errors = [],
      requests = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(error.message));
    await mockWorkspaceApi(page, {role: "platform_admin", requests});
    await page.goto(origin + "/");
    const visible = (name) =>
      page.getByRole("button", { name, exact: true }).filter({ visible: true });
    const navigate = name => navigateWorkspace(page, name);
    await visible(width <= 900 ? "Home" : "Overview").first().waitFor();
    const globalSearch = visible("Search records, pages and settings");
    assert.equal(await globalSearch.count(), 1, "Exactly one visible workspace search action");
    assert.equal(await page.locator(".erp-nav-sidebar__search-input").count(), 0, "Local module search is replaced");
    assert.equal(await page.locator(".twe-workspace-topbar").getByRole("button", { name: "Search records, pages and settings" }).count(), 0, "No duplicate topbar search");
    assert.equal(await globalSearch.evaluate((node, selector) => Boolean(node.closest(selector)), width <= 900 ? ".twe-mobile-sidebar" : ".twe-faako-sidebar"), true);
    if (width <= 900) {
      const bottom = page.locator(".twe-bottom-nav");
      assert.deepEqual(await bottom.locator("button").allTextContents(), [
        "Home",
        "Enquiries",
        "Proposals",
        "Content",
        "Account",
      ]);
      const menu = page.getByRole("button", { name: /^Menu/ });
      await menu.click();
      const drawer = page.getByRole("dialog", {
        name: "Travel With Ease menu",
      });
      await drawer.waitFor();
      await page.keyboard.press("Shift+Tab");
      assert.ok(
        await drawer.evaluate((node) => node.contains(document.activeElement)),
        "Drawer traps keyboard focus",
      );
      assert.equal(
        await page.locator(".ui-page-shell").evaluate((node) => node.inert),
        true,
      );
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      await expect(menu).toBeFocused();
      await menu.click();
      await page
        .locator(".ui-erp-dialog-backdrop")
        .click({ position: { x: width - 2, y: 880 } });
      await drawer.waitFor({ state: "hidden" });
    } else {
      await visible("Collapse navigation").click();
      await page.reload();
      await visible("Expand navigation").waitFor();
      assert.equal(await globalSearch.count(), 1, "Collapsed sidebar keeps its search icon");
      await globalSearch.click();
      const collapsedSearch = page.getByRole("dialog", { name: "Search workspace" });
      await collapsedSearch.waitFor();
      await page.keyboard.press("Escape");
      await collapsedSearch.waitFor({ state: "hidden" });
      await visible("Expand navigation").click();
      await page.keyboard.press("Control+k");
      await collapsedSearch.waitFor();
      await page.keyboard.press("Escape");
      await collapsedSearch.waitFor({ state: "hidden" });
    }
    if (width === 390) {
      await page.route("**/api/agent/search?*", async route => {
        const q = new URL(route.request().url()).searchParams.get("q");
        const item = { title: "Enquiry forms", description: "Trip and gift enquiries", section: "forms", group: "Pages", destination: {} };
        await route.fulfill({ json: { ok: true, data: q === "zzzz" ? { items: [], alternatives: [item] } : q === "many" ? { items: Array.from({length:8}, (_, index) => ({...item, title: `Result ${index+1}`, group: index < 4 ? "Pages" : "Settings"})), alternatives: [] } : { items: [item], alternatives: [] }, meta: { requestId: "isolated-search" } } });
      });
      await globalSearch.click();
      const search = page.getByRole("dialog", { name: "Search workspace" });
      const input = search.getByRole("searchbox");
      await input.fill("Enq");
      await search.getByRole("button", { name: "Search for Enquiry forms", exact: true }).waitFor();
      assert.equal(await search.locator("select").count(), 0);
      await input.fill("many");
      const refine = search.getByRole("group", {name:"Refine results"});
      const all = refine.getByRole("button", {name:"All",exact:true});
      const settings = refine.getByRole("button", {name:"Settings",exact:true});
      await all.waitFor();
      assert.equal(await all.getAttribute("aria-pressed"), "true");
      await settings.click();
      assert.equal(await settings.getAttribute("aria-pressed"), "true");
      assert.equal(await all.getAttribute("aria-pressed"), "false");
      assert.equal(await search.getByRole("button", {name:/^Result 1/}).count(), 0);
      assert.equal(await search.getByRole("button", {name:/^Result 5/}).count(), 1);
      await input.fill("zzzz");
      await search.getByText("No matches. Try these instead.", { exact: true }).waitFor();
      await search.getByRole("button", { name: "Enquiry forms", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await search.waitFor({ state: "hidden" });
    }
    await navigate("Staff");
    await page
      .getByRole("heading", { name: "Staff accounts", exact: true })
      .waitFor();
    const staffRow = page.locator(".twe-admin-staff-row").filter({
      has: page.locator(".staff-identity small", { hasText: "editor" }),
    }).first();
    assert.equal(await staffRow.evaluate(node => node.getBoundingClientRect().width >= node.parentElement.clientWidth - 2), true, "Staff row remains a full-width action");
    if (width <= 600) {
      assert.equal(await staffRow.locator(".staff-row-email").evaluate(node => getComputedStyle(node).display), "none", "Compact rows prioritise role over email");
    }
    await staffRow.click();
    assert.equal(await staffRow.getAttribute("aria-expanded"), "true");
    await page
      .getByText("STAFF-100000000002", { exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Change role", exact: true })
      .first()
      .click();
    const confirmation = page.getByRole("alertdialog", {
      name: "Change staff role",
    });
    await confirmation.waitFor();
    assert.equal(
      await confirmation
        .getByRole("button", { name: "Confirm role change", exact: true })
        .isDisabled(),
      true,
    );
    await confirmation
      .getByLabel("Role change approval reference")
      .fill("DEMO-ROLE");
    await confirmation
      .getByRole("button", { name: "Confirm role change", exact: true })
      .click();
    await confirmation.waitFor({ state: "hidden" });
    await page.screenshot({
      path: path.join(output, `staff-${width}.png`),
      fullPage: true,
    });
    await navigate("Activity");
    await page
      .getByRole("heading", {
        name: "Workspace activity",
        exact: true,
        level: 2,
      })
      .waitFor();
    await page
      .getByText("staff · role changed", { exact: true })
      .filter({ visible: true })
      .waitFor();
    if (width <= 900)
      assert.equal(
        await page.locator(".twe-bottom-nav [aria-current]").count(),
        0,
        "Side-only pages must not highlight Overview",
      );
    const activityRecord = page.locator(".twe-activity-record").filter({hasText:"staff · role changed"}).first();
    await activityRecord.locator("summary").click();
    assert.equal(await activityRecord.evaluate(node => node.open), true);
    await page
      .getByText("DEMO-ROLE", { exact: true })
      .filter({ visible: true })
      .waitFor();
    await page.screenshot({
      path: path.join(output, `activity-${width}.png`),
      fullPage: true,
    });
    // Import in Media management; section pickers are selection-only.
    await navigate("Media");
    await visible("Refresh Drive folder").click();
    await page.getByRole("button", { name: /^Demo photo — no Drive connection/ }).click();
    await page
      .getByRole("group", {
        name: "Import from the approved folder",
        exact: true,
      })
      .getByLabel(/^Alternative text/)
      .fill("Synthetic placement image");
    await visible("Import 1 selected image").click();
    const mediaCard = visible("Preview Synthetic placement image");
    await mediaCard.waitFor();
    assert.equal(await mediaCard.evaluate(node => node.getBoundingClientRect().width >= node.parentElement.clientWidth - 2), true, "Media card remains a full-width action");
    assert.equal(await mediaCard.isDisabled(), true, "Offline fixture does not allow media preview");
    await navigate("Content");
    const hero = page.locator('[data-cms-section="hero"]');
    await hero.getByRole("heading", { name: "Hero image", exact: true }).waitFor();
    const openPicker = hero.getByRole("button", { name: "Choose desktop image", exact: true });
    await openPicker.click();
    const picker = page.getByRole("dialog", { name: "Desktop image library" });
    await picker.waitFor();
    assert.equal(await picker.getByRole("button", { name: "Refresh Drive folder", exact: true }).count(), 0);
    // The offline media fixture disables standalone preview, but permits
    // selecting an imported asset in the existing placement picker.
    const selectCard = picker.getByRole("button", { name: "Select Synthetic placement image", exact: true });
    const librarySearch = picker.getByRole("textbox", { name: "Search library", exact: true });
    await librarySearch.fill("Synthetic placement image");
    await selectCard.waitFor();
    assert.equal(await selectCard.isEnabled(), true, "Placement picker permits selection in the isolated fixture");
    await librarySearch.press("Tab");
    assert.equal(await selectCard.evaluate(node => node === document.activeElement && node.matches(":focus-visible")), true, "Keyboard navigation exposes the media selection focus state");
    assert.equal(await selectCard.evaluate(node => { const style = getComputedStyle(node); return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2; }), true, "Media card retains a visible keyboard focus indicator");
    await selectCard.press("Enter");
    assert.equal(await selectCard.getAttribute("aria-pressed"), "true");
    await picker.getByRole("button", { name: "Use selected image", exact: true }).click();
    await picker.waitFor({ state: "hidden" });
    await page.waitForFunction(() =>
      document
        .querySelector(".draft-save-status")
        ?.textContent.includes("Saved · version 2"),
    );
    await hero.getByLabel("Desktop vertical focus").fill("25");
    await visible("Save draft").click();
    await visible("Preview saved content").click();
    await hero.getByRole("button", { name: "Reset to approved image", exact: true }).click();
    await visible("Save draft").click();
    await navigate("Appearance");
    await page.getByRole("heading", { name: "Brand & Assets", exact: true }).last().waitFor();
    await page.getByRole("button", { name: "Open asset library", exact: true }).click();
    const assetLibrary = page.getByRole("dialog", { name: "Asset library", exact: true });
    const assetActions = assetLibrary.locator(".twe-asset-actions").first();
    await assetActions.locator("summary").click();
    await assetActions.getByRole("button", { name: "Archive Synthetic placement image", exact: true }).click();
    await page.getByRole("dialog", { name: "Archive this image?", exact: true })
      .getByRole("button", { name: "Archive image", exact: true }).click();
    const restoredAssetLibrary = page.getByRole("dialog", { name: "Asset library", exact: true });
    const libraryPane = restoredAssetLibrary.locator(".twe-media-picker-library");
    await expect(libraryPane).toBeFocused();
    await expect(restoredAssetLibrary.getByText("Your library is empty", { exact: true })).toBeVisible();
    await restoredAssetLibrary.getByRole("button", { name: "Close", exact: true }).click();
    await navigate("System");
    await page
      .getByRole("heading", { name: "Security activity", exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: path.join(output, `system-${width}.png`),
      fullPage: true,
    });
    await page.unroute("**/api/**");
    await mockWorkspaceApi(page, {role: "editor", requests});
    await page.goto(origin);
    await visible(width <= 900 ? "Home" : "Overview").first().waitFor();
    if (width <= 900) await page.getByRole("button", { name: /^Menu/ }).click();
    for (const name of ["Staff", "Activity", "System", "Administration", "Staff access", "System administration"])
      assert.equal(await visible(name).count(), 0);
    assert.ok(requests.length > 0, "Actual API client exercised against isolated HTTP fixtures");
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log(
    JSON.stringify({
      passed: true,
      widths: [320, 390, 600, 768, 1024, 1440],
      screenshots: output,
      scope:
        "Role controls, placement drafts, activity, responsive navigation and keyboard",
    }),
  );
} finally {
  await browser.close();
}
