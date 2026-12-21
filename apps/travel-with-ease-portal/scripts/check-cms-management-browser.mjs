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
    if (width === 390) {
      const dashboard = page.locator(".twe-operations-dashboard");
      await expect(dashboard.getByRole("button", { name: "Open proposals", exact: true }).locator(".ui-kpi-card__value")).toHaveText("1");
      await expect(dashboard.getByRole("button", { name: "Open travel packs", exact: true }).locator(".ui-kpi-card__value")).toHaveText("0");
      const sentPacks = dashboard.getByRole("button", { name: "Open packs sent", exact: true });
      await expect(sentPacks).toBeVisible();
      const [packResponse] = await Promise.all([
        page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.pathname === "/api/agent/travel-plans" && url.searchParams.get("stage") === "pack" && url.searchParams.get("status") === "delivered";
        }),
        sentPacks.click(),
      ]);
      assert.ok(packResponse.ok());
      await expect(page.locator(".travel-plans-workspace").getByRole("heading", { name: "Travel Packs", exact: true })).toBeVisible();
      await navigate("Proposals");
      const workspace = page.locator(".travel-plans-workspace");
      await workspace.getByRole("heading", { name: "Proposals", exact: true }).waitFor();
      const createAction = workspace.locator(".travel-plans-workspace__header").getByRole("button", { name: "Create group proposal", exact: true });
      const contrast = await createAction.evaluate(node => {
        const luminance = value => {
          const [r, g, b] = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => {
            const s = channel / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const foreground = luminance(getComputedStyle(node.querySelector(".action-label")).color);
        const background = luminance(getComputedStyle(node).backgroundColor);
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
      assert.ok(contrast >= 4.5, "Proposal action text must have accessible contrast");
      await createAction.click();
      const modal = page.getByRole("dialog", { name: "Create group proposal", exact: true });
      await modal.waitFor();
      const planTitle = modal.getByRole("textbox", { name: /^Plan title\b/ });
      await expect(planTitle).toHaveAttribute("required", "");
      await planTitle.fill("Browser acceptance trip");
      await modal.getByRole("textbox", { name: /^Destination\b/ }).fill("Zanzibar");
      for (const label of ["Start date", "End date"]) {
        const trigger = modal.getByRole("button", { name: label, exact: true });
        await expect(trigger).toBeVisible();
        const geometry = await trigger.evaluate(node => ({
          trigger: getComputedStyle(node).borderTopWidth,
          shell: getComputedStyle(node.parentElement).borderTopWidth,
          field: getComputedStyle(node.closest(".ui-field")).borderTopWidth,
          nested: Boolean(node.closest(".ui-field__control")),
        }));
        assert.equal(geometry.nested, false, "Date trigger is not nested inside a text input border");
        assert.equal(geometry.trigger, "1px");
        assert.equal(geometry.shell, "0px");
        assert.equal(geometry.field, "0px");
      }
      const startDate = modal.getByRole("button", { name: "Start date", exact: true });
      await startDate.click();
      const calendar = page.getByRole("dialog", { name: "Choose date", exact: true });
      await calendar.waitFor();
      await calendar.getByRole("button", { name: "Today", exact: true }).click();
      await calendar.waitFor({ state: "hidden" });
      const write = (suffix) => page.waitForResponse(response => {
        const request = response.request();
        return request.method() === "POST" && new URL(request.url()).pathname.match(/^\/api\/agent\/travel-plans(?:\/TP-[A-F0-9]{12}(?:\/[^/]+){1,2})?$/) && new URL(request.url()).pathname.endsWith(suffix);
      });
      const created = write("/travel-plans");
      await modal.getByRole("button", { name: "Create group proposal", exact: true }).click();
      const creation = await created;
      assert.ok(creation.ok(), "Proposal creation succeeds over the browser HTTP boundary");
      assert.match(creation.request().headers()["content-type"], /application\/json/i);
      const payload = creation.request().postDataJSON();
      assert.equal(payload.stage, "proposal");
      assert.equal(payload.body.trip.currency, "GHS");
      assert.equal(payload.sourceKind, "scratch");
      assert.equal(payload.sourceId, null);
      assert.equal(payload.body.trip.destination, "Zanzibar");
      await modal.waitFor({ state: "hidden" });
      const builder = page.locator(".travel-plan-builder");
      await builder.getByRole("heading", { name: "Browser acceptance trip", exact: true }).waitFor();
      const saved = write("/draft");
      await builder.getByRole("textbox", { name: /^Plan title\b/ }).fill("Browser acceptance updated");
      await builder.getByRole("button", { name: "Save draft", exact: true }).click();
      const saveResponse = await saved;
      assert.ok(saveResponse.ok());
      assert.match(saveResponse.request().headers()["content-type"], /application\/json/i);
      assert.equal(saveResponse.request().postDataJSON().body.trip.title, "Browser acceptance updated");
      await expect(builder.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
      const command = builder.locator(".travel-plan-builder__command");
      assert.equal(await command.evaluate(node => getComputedStyle(node).position), "sticky");
      const previewAction = command.getByRole("button", { name: "Preview", exact: true });
      await previewAction.click();
      const proposalPreviewDialog = page.getByRole("dialog", { name: "Proposal preview", exact: true });
      await expect(proposalPreviewDialog.locator(".twe-staff-document-preview")).toBeVisible();
      await proposalPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
      await expect(proposalPreviewDialog).toHaveCount(0);
      await expect(previewAction).toBeFocused();
      await expect(builder.locator(".travel-plan-builder__form")).toBeVisible();
      const addAll = builder.getByRole("button", { name: "Add all sections", exact: true });
      await addAll.click();
      await expect(builder.locator(".travel-plan-section-list > li")).toHaveCount(14);
      await expect(addAll).toBeDisabled();
      await expect(builder.getByRole("textbox", { name: /^Plan title\b/ })).toHaveValue("Browser acceptance updated");
      const bulkSave = write("/draft");
      await command.getByRole("button", { name: "Save draft", exact: true }).click();
      const bulkResponse = await bulkSave;
      assert.ok(bulkResponse.ok());
      const sections = bulkResponse.request().postDataJSON().body.sections;
      assert.equal(sections.length, 14);
      assert.equal(new Set(sections.map(section => section.type)).size, 14);
      assert.ok(sections.some(section => section.type === "essentials"));
      assert.ok(!sections.some(section => section.type === "spending"), "the trip budget is pack-only");
      await expect(builder.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
      await expect(builder.getByRole("button", { name: "Send for review", exact: true })).toHaveCount(0);
      const approval = write("/approve");
      await builder.getByRole("button", { name: "Approve", exact: true }).click();
      const approvalResponse = await approval;
      assert.ok(approvalResponse.ok());
      assert.match(approvalResponse.request().headers()["content-type"], /application\/json/i);
      await expect(builder.locator(".travel-plan-builder__header p")).toContainText("Approved");
      await expect(builder.locator(".travel-plan-builder__form")).toHaveCount(0);
      await expect(builder.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(0);
      await expect(builder.getByRole("button", { name: "Reopen draft", exact: true })).toHaveCount(0);
      const startUpdate = write("/start-update");
      await builder.getByRole("button", { name: "Update Proposal", exact: true }).click();
      assert.ok((await startUpdate).ok());
      await expect(builder.locator(".travel-plan-builder__header p")).toContainText("Approved · Update Draft");
      await expect(builder.locator(".travel-plan-builder__form")).toBeVisible();
      await expect(builder.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
      const discardUpdate = write("/update/discard");
      await builder.getByRole("button", { name: "Discard update", exact: true }).click();
      const discardDialog = page.getByRole("alertdialog", { name: "Discard this update?" });
      await discardDialog.getByRole("button", { name: "Discard update", exact: true }).click();
      assert.ok((await discardUpdate).ok());
      await expect(builder.locator(".travel-plan-builder__header p")).not.toContainText("Update Draft");
      await expect(builder.getByRole("button", { name: "Update Proposal", exact: true })).toBeVisible();
      await builder.getByRole("button", { name: "Back to Proposals", exact: true }).click();
      await workspace.getByRole("heading", { name: "Proposals", exact: true }).waitFor();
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
    const websitePreviewTrigger = visible("Preview saved content");
    await websitePreviewTrigger.click();
    const websitePreviewDialog = page.getByRole("dialog", { name: "Home preview", exact: true });
    await expect(websitePreviewDialog.getByRole("region", { name: "Saved content preview", exact: true })).toBeVisible();
    await websitePreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(websitePreviewDialog).toHaveCount(0);
    await expect(websitePreviewTrigger).toBeFocused();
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
