// Real portal components, isolated HTTP fixtures; no hosted requests or mutations.
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { mockWorkspaceApi } from "../test/fixtures/browser-api.js";
const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const { chromium, expect } = require("@playwright/test");
async function assertMobileHeader(page) {
  const header = page.locator(".twe-mobile-header-actions");
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const search = header.getByRole("button", { name: "Search records, pages and settings" });
  await expect(header).toHaveCSS("border-top-width", "0px");
  await expect(header).toHaveCSS("padding-top", "0px");
  for (const control of [menu, search]) {
    await expect(control).toBeVisible();
    await expect(control).toHaveCSS("border-top-width", "0px");
    await expect(control).toHaveCSS("box-shadow", "none");
    await expect(control.locator("svg")).toBeVisible();
    assert.equal((await control.textContent()).trim(), "");
    const box = await control.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
  }
  return menu;
}
async function assertStackedMenu(drawer) {
  const nav = drawer.getByRole("navigation", { name: "All workspace modules" });
  const boxes = await Promise.all((await nav.getByRole("button").all()).map(button => button.boundingBox()));
  assert.ok(boxes.length > 1);
  for (let i = 1; i < boxes.length; i++) {
    assert.ok(Math.abs(boxes[i].x - boxes[0].x) < 1);
    assert.ok(Math.abs(boxes[i].width - boxes[0].width) < 1);
    assert.ok(boxes[i].y >= boxes[i - 1].y + boxes[i - 1].height);
  }
}
const origin = process.env.TWE_TEST_PORTAL_ORIGIN || "http://127.0.0.1:5197";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const output = await mkdtemp(path.join(tmpdir(), "twe-mobile-navigation-"));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
});
try {
  for (const role of ["owner", "editor", "platform_admin"]) {
    for (const width of [320, 375, 390, 428, 768, 1024]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 }, hasTouch: width <= 900,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await mockWorkspaceApi(page, { role });
      await page.goto(origin);
      await page.locator(".session-toolbar").waitFor();
      await expect(page.getByRole("button", { name: "Open profile for Demo Owner" })).toBeVisible();
      await expect(page.locator(".twe-topbar-identity small")).toHaveText(
        role === "platform_admin" ? "Superadmin" : role,
      );
      const nav = page.getByRole("navigation", { name: "Workspace shortcuts" });
      if (width > 900) {
        await expect(nav).toBeHidden();
        const sidebar = page.getByRole("navigation", { name: "Staff navigation" });
        await expect(sidebar).toBeVisible();
        await expect(sidebar.getByRole("button", { name: "Content", exact: true })).toBeVisible();
        await sidebar.getByRole("button", { name: "Content", exact: true }).click();
        await expect(sidebar.getByRole("group", { name: "Content sections" })).toBeVisible();
        await expect(sidebar.getByRole("button", { name: "Brand & Assets", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Collapse navigation", exact: true }).click();
        await expect(page.locator(".twe-faako-sidebar")).toHaveClass(/is-collapsed/);
        await expect(sidebar.getByRole("group", { name: "Content sections" })).toHaveCount(0);
        await page.getByRole("button", { name: "Expand navigation", exact: true }).click();
        await expect(sidebar.getByRole("group", { name: "Content sections" })).toBeVisible();
        const contentGroup = sidebar.getByRole("group", { name: "Content sections" });
        await contentGroup.getByRole("button", { name: "Packages", exact: true }).click();
        await expect(contentGroup.getByRole("button", { name: "Packages", exact: true })).toHaveAttribute("aria-current", "page");
        await sidebar.getByRole("button", { name: "Brand & Assets", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Brand & Assets", exact: true }).last()).toBeVisible();
        await expect(page.locator(".twe-mobile-content-tabs")).toBeHidden();
        await sidebar.getByRole("button", { name: "Overview", exact: true }).click();
        assert.ok(await page.evaluate(async () => {
          await document.fonts.load('400 24px "Poiret One"');
          await document.fonts.load('500 15px "Quicksand"');
          await document.fonts.load('800 14px "Inter"');
          return [...document.fonts].some(font => font.family.replaceAll('"', '') === "Poiret One" && font.status === "loaded")
            && [...document.fonts].some(font => font.family.replaceAll('"', '') === "Quicksand" && font.status === "loaded")
            && [...document.fonts].some(font => font.family.replaceAll('"', '') === "Inter" && font.status === "loaded");
        }), "The website-matched fonts must actually load, not just appear in CSS declarations.");
      } else {
        await expect(nav).toBeVisible();
        assert.deepEqual(await nav.getByRole("button").allTextContents(),
          ["Home", "Enquiries", "Proposals", "Content", "Account"]);
        for (const label of ["Home", "Enquiries", "Proposals", "Content", "Account"]) {
          const tab = nav.getByRole("button", { name: label, exact: true });
          await tab.click();
          await expect(tab).toHaveAttribute("aria-current", "page");
          await expect(tab.locator("span")).toBeVisible();
          assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
          assert.equal(await tab.evaluate((node) => getComputedStyle(node).backgroundColor), "rgb(255, 255, 255)");
          for (const inactive of await nav.locator("button:not([aria-current])").all()) {
            if (width >= 600) await expect(inactive.locator("span")).toBeVisible();
            else await expect(inactive.locator("span")).toBeHidden();
            assert.ok(await inactive.getAttribute("aria-label"));
          }
          for (const button of await nav.getByRole("button").all()) {
            const box = await button.boundingBox();
            assert.ok(box.width >= 44 && box.height >= 44);
          }
          const box = await nav.boundingBox();
          assert.ok(box.x >= 12 && box.x + box.width <= width - 12);
          assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1);
          assert.ok(box.height >= 64 && box.height <= 72);
        }
        await nav.getByRole("button", { name: "Home", exact: true }).focus();
        await page.keyboard.press("Tab");
        const enquiries = nav.getByRole("button", { name: "Enquiries", exact: true });
        await expect(enquiries).toBeFocused();
        assert.equal(await enquiries.evaluate((node) => getComputedStyle(node).outlineWidth), "3px");
        assert.equal(await enquiries.evaluate((node) => getComputedStyle(node).transitionDuration), "0s");
        await page.keyboard.press("Enter");
        await expect(enquiries).toHaveAttribute("aria-current", "page");
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(enquiries).toBeFocused();

        const menu = await assertMobileHeader(page);
        await menu.click();
        const drawer = page.getByRole("dialog", { name: "Travel With Ease menu" });
        await expect(drawer).toBeVisible();
        await assertStackedMenu(drawer);
        assert.equal(await nav.evaluate((node) => node.inert), true);
        for (const item of await drawer.getByRole("navigation").getByRole("button").all()) {
          assert.equal(await item.getAttribute("title"), null);
          await expect(item).toHaveCSS("font-family", /Inter/);
          await expect(item).toHaveCSS("font-weight", "800");
          const box = await item.boundingBox();
          assert.ok(box.width >= 120 && box.height >= 44);
        }
        const selected = drawer.locator('[aria-current="page"]');
        await selected.hover();
        assert.equal(
          await selected.evaluate((node) => getComputedStyle(node).color),
          "rgb(1, 12, 51)",
        );
        assert.equal(
          await selected.evaluate((node) => getComputedStyle(node).backgroundColor),
          "rgb(244, 237, 227)",
        );
        await page.keyboard.press("Shift+Tab");
        assert.equal(await drawer.evaluate((node) => node.contains(document.activeElement)), true);
        assert.equal(await drawer.getByRole("button", { name: "Templates", exact: true }).count(), 1);
        for (const label of ["Staff", "Activity"]) {
          assert.equal(await drawer.getByRole("button", { name: label, exact: true }).count(), role === "editor" ? 0 : 1);
        }
        assert.equal(await drawer.getByRole("button", { name: "System", exact: true }).count(), role === "platform_admin" ? 1 : 0);
        await page.keyboard.press("Escape");
        await expect(drawer).toBeHidden();
        await expect(menu).toBeFocused();
        await menu.click();
        await page.locator(".ui-erp-dialog-backdrop").click({ position: { x: width - 2, y: 880 } });
        await expect(drawer).toBeHidden();
        if (role !== "editor") {
          await menu.click();
          await drawer.getByRole("button", { name: "Activity", exact: true }).click();
          await expect(drawer).toBeHidden();
          assert.equal(await nav.locator("[aria-current]").count(), 0);
        }
        await nav.getByRole("button", { name: "Content", exact: true }).click();
        const contentTabs = page.getByRole("navigation", { name: "Content workspace" });
        await contentTabs.getByRole("button", { name: "Brand & Assets", exact: true }).click();
        await expect(contentTabs.getByRole("button", { name: "Brand & Assets", exact: true })).toHaveAttribute("aria-current", "page");
        await expect(nav.getByRole("button", { name: "Content", exact: true })).toHaveAttribute("aria-current", "page");
        await contentTabs.getByRole("button", { name: "Website Content", exact: true }).click();
        await expect(contentTabs.getByRole("button", { name: "Website Content", exact: true })).toHaveAttribute("aria-current", "page");
        // Hold a failed autosave so a genuine dirty edit cannot disappear before confirmation.
        await page.route("**/api/agent/content/*/draft", (route) => route.fulfill({
          status: 503, json: { ok: false, error: { code: "service_unavailable", message: "Synthetic autosave failure" } },
        }));
        await page.getByLabel(/^Heading/).fill("Unsaved navigation test");
        await nav.getByRole("button", { name: "Home", exact: true }).click();
        const discardDialog = page.locator(".ui-erp-dialog-backdrop");
        await discardDialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(nav.getByRole("button", { name: "Content", exact: true })).toHaveAttribute("aria-current", "page");
        await expect(page.getByLabel(/^Heading/)).toHaveValue("Unsaved navigation test");
        await nav.getByRole("button", { name: "Home", exact: true }).click();
        await page.locator(".ui-erp-dialog-backdrop")
          .getByRole("button", { name: "Discard and continue", exact: true }).click();
        await expect(nav.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
        assert.ok(await page.locator(".portal-shell > .ui-page-shell").evaluate((node) => parseFloat(getComputedStyle(node).paddingBottom) >= 100));
        // Content can finish rendering after navigation changes. Check the
        // final scrolled layout, not the first frame after scrollTo(), while
        // retaining the real minimum clearance requirement at every viewport.
        await expect.poll(async () => {
          await page.evaluate(() => {
            const scroller = document.scrollingElement || document.documentElement;
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
          });
          const tutorialEnd = await page.getByText("Help & tutorials", { exact: true }).boundingBox();
          const dock = await nav.boundingBox();
          return dock.y - (tutorialEnd.y + tutorialEnd.height);
        }, {
          message: "Help & tutorials must clear the fixed mobile navigation dock by at least 8px",
          timeout: 5000,
        }).toBeGreaterThanOrEqual(8);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (role === "owner") await page.screenshot({ path: path.join(output, `owner-${width}.png`) });
      }
      assert.deepEqual(errors, []);
      console.log(`PASS ${role} ${width}px`);
      await context.close();
    }
  }
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 900 }, hasTouch: true,
      colorScheme: "dark", reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mockWorkspaceApi(page, { role: "owner" });
    await page.goto(origin);
    await expect(page.locator("html")).toHaveAttribute("data-admin-theme", "dark");
    const nav = page.getByRole("navigation", { name: "Workspace shortcuts" });
    for (const label of ["Home", "Enquiries", "Proposals", "Content", "Account"]) {
      await nav.getByRole("button", { name: label, exact: true }).click();
      await expect(nav.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const brightSurfaces = await page.locator("body *:visible").evaluateAll((nodes) => nodes.filter((node) => {
        const box = node.getBoundingClientRect();
        if (box.width * box.height < 1200) return false;
        const match = getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number);
        return match?.length >= 3 && match[3] !== 0 && match[0] > 235 && match[1] > 235 && match[2] > 235;
      }).map((node) => `${node.tagName.toLowerCase()}.${node.className}`).slice(0, 8));
      assert.deepEqual(brightSurfaces, [], `${label} contains light surfaces in dark mode: ${brightSurfaces.join(", ")}`);
    }
    const menu = await assertMobileHeader(page);
    await menu.click();
    const drawer = page.getByRole("dialog", { name: "Travel With Ease menu" });
    await expect(drawer).toBeVisible();
    await assertStackedMenu(drawer);
    const current = drawer.locator('nav button[aria-current="page"]');
    const inactive = drawer.locator("nav button:not([aria-current])").first();
    for (const item of await drawer.locator("nav button").all()) {
      await expect(item).toHaveCSS("font-family", /Inter/);
      await expect(item).toHaveCSS("font-weight", "800");
    }
    await expect(current).toHaveCSS("color", "rgb(8, 16, 32)");
    await expect(current).toHaveCSS("background-color", "rgb(240, 207, 135)");
    await inactive.hover();
    await expect(inactive).toHaveCSS("color", "rgb(244, 246, 250)");
    await expect(inactive).toHaveCSS("background-color", "rgb(36, 51, 79)");
    await current.hover();
    await expect(current).toHaveCSS("color", "rgb(8, 16, 32)");
    await expect(inactive).toHaveCSS("color", "rgb(244, 246, 250)");
    await page.screenshot({ path: path.join(output, "owner-dark-menu-390.png"), fullPage: true });
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await page.screenshot({ path: path.join(output, "owner-dark-390.png"), fullPage: true });
    assert.deepEqual(errors, []);
    console.log("PASS owner dark 390px");
    await context.close();
  }
  for (const signedIn of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
    await mockWorkspaceApi(page);
    await page.route("**/api/auth/session", (route) => route.fulfill({
      status: signedIn ? 200 : 401,
      json: signedIn ? { ok: true, data: { user: { id: "restricted", role: "editor", permissions: [] }, csrfToken: "synthetic" } }
        : { ok: false, error: { code: "authentication_error", message: "Synthetic signed-out session" } },
    }));
    await page.goto(origin);
    if (signedIn) {
      const nav = page.getByRole("navigation", { name: "Workspace shortcuts" });
      await expect(nav).toBeVisible();
      assert.deepEqual(await nav.getByRole("button").allTextContents(), ["Home", "Account"]);
    } else {
      await page.getByRole("heading", { name: "Staff sign-in", exact: true }).waitFor();
      assert.equal(await page.locator(".twe-bottom-nav").count(), 0);
    }
    await page.close();
  }
  console.log(`Screenshots: ${output}`);
} finally {
  await browser.close();
}
