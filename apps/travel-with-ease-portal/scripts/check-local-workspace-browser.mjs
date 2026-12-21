import { navigateWorkspace } from "./navigate-workspace.mjs";
// Actual local fixture server and portal; no Playwright API interception.
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(
  new URL("../../stroane-web/package.json", import.meta.url),
);
const { chromium } = require("@playwright/test");
const output = await mkdtemp(path.join(tmpdir(), "twe-workspace-refinements-"));
const portal = `http://127.0.0.1:${process.env.TWE_PORTAL_PORT || 5188}`,
  web = `http://127.0.0.1:${process.env.TWE_PUBLIC_PORT || 4328}`;
for (const origin of [portal, web]) {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(origin)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Owned local servers starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(
    ready,
    "Start pnpm run dev:twe:workspace before browser acceptance.",
  );
}
const reset = () =>
  fetch(portal + "/__workspace", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-TWE-Workspace": "local-preview",
    },
    body: JSON.stringify({ action: "role", role: "owner" }),
  });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {}),
});
try {
  const widths = [320, 375, 390, 430, 768, 1440];
  for (const width of widths) {
    assert.equal((await reset()).status, 200);
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
      hasTouch: width < 768,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const assertNoHorizontalOverflow = async label => {
      const result = await page.evaluate(() => ({
        viewport: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        offenders: [...document.querySelectorAll("body *")].filter(node => {
          if (!(node instanceof HTMLElement) || !node.getClientRects().length) return false;
          if (node.closest(".visual-preview__canvas")) return false;
          // Tickets wait off screen inside their own scrolling row; the row itself must fit.
          if (node.parentElement?.closest(".private-pack__flight-track")) return false;
          const rect = node.getBoundingClientRect();
          return rect.right > innerWidth + 1 || rect.left < -1;
        }).slice(0, 10).map(node => ({ tag: node.tagName, className: node.className, text: node.textContent?.trim().slice(0, 80) })),
      }));
      assert.equal(result.documentWidth <= result.viewport, true, `${label}: document overflow ${JSON.stringify(result)}`);
      assert.deepEqual(result.offenders, [], `${label}: elements escape the viewport`);
    };
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      [portal, web].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );
    await page.goto(portal, { waitUntil: "networkidle" });
    await page
      .getByRole("heading", { name: "Dashboard", exact: true })
      .waitFor();
    await page
      .getByRole("complementary", { name: "Local workspace preview" })
      .waitFor();
    await assertNoHorizontalOverflow("dashboard");
    await page.screenshot({
      path: path.join(output, `dashboard-${width}.png`),
      fullPage: true,
    });
    const navigate = name => navigateWorkspace(page, name);
    await navigate("Content");
    const websiteContentTab = page.getByRole("button", { name: "Website Content", exact: true });
    if (await websiteContentTab.isVisible()) await websiteContentTab.click();
    await page.getByLabel(/^Heading/).waitFor();
    await page.getByLabel(/^Heading/).fill("Local-only edited heading");
    await page.waitForFunction(() =>
      document
        .querySelector(".draft-save-status")
        ?.textContent.includes("Saved · version 2"),
    );
    await page
      .getByRole("button", { name: "Preview saved content", exact: true })
      .click();
    const contentPreview = page.getByRole("dialog", { name: /preview/i });
    await contentPreview.waitFor();
    await page
      .getByRole("heading", { name: "Local-only edited heading", exact: true })
      .waitFor();
    await page.screenshot({
      path: path.join(output, `content-${width}.png`),
      fullPage: true,
    });
    await assertNoHorizontalOverflow("content preview dialog");
    await page.keyboard.press("Escape");
    await contentPreview.waitFor({ state: "detached" });
    const contentPreviewButton = page.getByRole("button", { name: "Preview saved content", exact: true });
    await contentPreviewButton.waitFor();
    assert.equal(await contentPreviewButton.evaluate(node => document.activeElement === node), true, "content preview returns focus to its trigger");
    await navigate("Enquiries");
    await page.getByRole("button", { name: /Alexandra-Montgomery-Worthington/ }).waitFor();
    await assertNoHorizontalOverflow("enquiry list with long values");
    await page
      .getByRole("button", { name: /Demo Traveller/ })
      .first()
      .click();
    await page.screenshot({
      path: path.join(output, `enquiry-${width}.png`),
      fullPage: true,
    });
    await navigate("Proposals");
    const requestedPlan = page.getByRole("button",{name:/Group proposal with requested changes/});
    await requestedPlan.getByText("Changes requested", { exact: true }).waitFor();
    await requestedPlan.click();
    const clientFeedback = page.getByRole("region", { name: "Client feedback", exact: true });
    await clientFeedback.getByText(/Could we fly out on the Friday instead/).waitFor();
    await clientFeedback.getByText("Demo Traveller A", { exact: true }).waitFor();
    await assertNoHorizontalOverflow("client feedback");
    await page.screenshot({path:path.join(output,`client-feedback-${width}.png`),fullPage:true});
    await navigate("Travel Packs");
    await page.getByRole("button",{name:/Istanbul editorial Travel Pack/}).click();
    await page.getByRole("heading",{name:"Istanbul editorial Travel Pack",exact:true}).waitFor();
    await assertNoHorizontalOverflow("travel pack");
    assert.equal(await page.getByText(/Updated 27 Oct 2026/).count()>0,true);
    // The client document appears only in the preview dialog, never below the record.
    assert.equal(await page.locator(".twe-staff-document-preview").count(),0);
    const messageHistory = page.locator("details.twe-history-disclosure", { hasText: "Message history" });
    assert.equal(await messageHistory.evaluate(node => node.open), false, "message history starts collapsed");
    await messageHistory.locator("summary").click();
    await messageHistory.getByRole("button", { name: /Your Istanbul travel pack, Demo/ }).waitFor();
    await assertNoHorizontalOverflow("open message history");
    await page.screenshot({path:path.join(output,`message-history-${width}.png`),fullPage:true});
    await messageHistory.locator("summary").click();
    const packPreviewButton = page.getByRole("button", { name: "Preview", exact: true });
    await packPreviewButton.click();
    const packPreview = page.getByRole("dialog", { name: "Travel Pack preview", exact: true });
    await packPreview.waitFor();
    // The projection request is debounced.
    await packPreview.locator(".twe-staff-document-preview").getByText("Welcome to your private Travel Pack.",{exact:true}).waitFor();
    await assertNoHorizontalOverflow("travel pack preview dialog");
    const tickets = await packPreview.locator(".private-pack__flight-track").evaluate(node => ({
      scrolls: node.scrollWidth > node.clientWidth && getComputedStyle(node).overflowX === "auto",
      tops: new Set([...node.children].map(child => Math.round(child.getBoundingClientRect().top))).size,
      sizes: new Set([...node.querySelectorAll(".tear-ticket")].map(ticket => Math.round(ticket.getBoundingClientRect().height))).size,
      flights: [...node.querySelectorAll("h3")].map(heading => heading.textContent),
    }));
    assert.deepEqual(tickets, { scrolls: true, tops: 1, sizes: 1, flights: ["Demo Air · DA 101", "Demo Regional · DR 7", "Demo Air · DA 103", "Demo Air · DA 104"] }, "flights share one scrolling row in departure order");
    await packPreview.getByRole("button", { name: "Next flight", exact: true }).waitFor();
    assert.equal(await packPreview.getByText("Restore stub").count(), 0);
    await page.screenshot({path:path.join(output,`travel-pack-preview-${width}.png`),fullPage:true});
    await page.keyboard.press("Escape");
    await packPreview.waitFor({ state: "detached" });
    assert.equal(await packPreviewButton.evaluate(node => document.activeElement === node), true, "Travel Pack preview returns focus to its trigger");
    await page.screenshot({path:path.join(output,`travel-pack-${width}.png`),fullPage:true});
    await page
      .getByRole("button", { name: "Preview role", exact: true })
      .click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("option", { name: "Editor", exact: true }).click();
    await page.waitForFunction(() =>
      document
        .querySelector(".session-toolbar")
        ?.textContent.includes("editor"),
    );
    assert.equal(
      await page.getByRole("button", { name: "System", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Staff", exact: true }).count(),
      0,
    );
    await page
      .getByRole("button", { name: "Preview role", exact: true })
      .click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("option", { name: "Superadmin", exact: true }).click();
    await page.waitForFunction(() =>
      document
        .querySelector(".session-toolbar")
        ?.textContent.includes("Superadmin"),
    );
    await navigate("System");
    await page.screenshot({
      path: path.join(output, `system-${width}.png`),
      fullPage: true,
    });
    await page.goto(web, { waitUntil: "networkidle" });
    const consent = page.getByRole("button", {
      name: "Essential only",
      exact: true,
    });
    if (await consent.isVisible()) await consent.click();
    const services = page.locator("#services");
    await services.scrollIntoViewIfNeeded();
    assert.equal(await services.locator(".home-services__item").count(), 4);
    assert.equal(await services.locator("img.home-services__photo").count(), 1,
      "Keep the original approved editorial photo");
    assert.equal(await services.locator(".tilted-card").count(), 0,
      "Services are now normal cards rather than tickets");
    const featured = page.locator(".featured-journeys");
    await featured.scrollIntoViewIfNeeded();
    const backgrounds = featured.locator(".twe-package-ticket .tilted-card__img");
    assert.equal(await backgrounds.count(), 2,
      "Approved featured packages use photographic ticket faces");
    assert.deepEqual(await backgrounds.evaluateAll(images => images.map(image => image.getAttribute("alt"))),
      ["", ""], "Decorative package photographs must not duplicate screen-reader headings");
    assert.equal(
      await services
        .locator(".home-services__row")
        .first()
        .evaluate((node) => getComputedStyle(node).boxShadow),
      "none",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await services.screenshot({
      path: path.join(output, `services-${width}.png`),
    });
    for (const [url, immersivePackage] of [
      ["/packages/nairobi", true],
      ["/services/full-trip-planning", false],
      ["/journal/six-documents-every-ghanaian-traveller-needs", false],
      ["/journal/a-few-things-i-wish-id-known-before-kenya", false],
    ]) {
      const response = await page.goto(web + url, {
        waitUntil: "domcontentloaded",
      });
      assert.equal(response.status(), 200);
      const breadcrumb = page.getByRole("navigation", {
        name: "Breadcrumb",
        exact: true,
      });
      if (immersivePackage) {
        assert.equal(await breadcrumb.count(), 0,
          "Package details retain the approved full-bleed hero instead of an editorial breadcrumb");
        assert.equal(await page.locator(".package-experience__hero").isVisible(), true);
        assert.equal(await page.getByRole("link", { name: "All packages", exact: true }).isVisible(), true);
      } else {
        assert.equal(await breadcrumb.locator("li").count(), 3);
        assert.equal(
          await breadcrumb.locator("[aria-current=page] a").count(),
          0,
        );
        assert.equal(await breadcrumb.getByRole("link").count(), 2);
        await breadcrumb.getByRole("link", { name: "Home", exact: true }).focus();
        assert.notEqual(
          await breadcrumb
            .getByRole("link", { name: "Home", exact: true })
            .evaluate((node) => getComputedStyle(node).outlineStyle),
          "none",
        );
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    }
    await page.screenshot({
      path: path.join(output, `breadcrumbs-${width}.png`),
    });
    assert.deepEqual(errors, []);
    await context.close();
  }
  const noJs = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 900 },
  });
  const page = await noJs.newPage();
  await page.goto(web + "/services/full-trip-planning");
  assert.equal(
    await page
      .getByRole("navigation", { name: "Breadcrumb", exact: true })
      .getByRole("link")
      .count(),
    2,
  );
  await noJs.close();
  console.log(
    JSON.stringify({
      passed: true,
      widths,
      noJavaScript: true,
      screenshots: output,
      providers: "none; isolated local fixtures",
    }),
  );
} finally {
  try { await reset(); } finally { await browser.close(); }
}
