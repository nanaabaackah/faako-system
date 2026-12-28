// Actual Astro templates and Faako controls; synthetic local content only.
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const { chromium, expect } = require("@playwright/test");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), "twe-collections-"));
const origin = process.env.TWE_TEST_WEB_ORIGIN || "http://127.0.0.1:4361";
assert.equal(new URL(origin).hostname, "127.0.0.1");
let server, browser, logs = "";
try {
  if (!process.env.TWE_TEST_WEB_ORIGIN) {
    server = spawn(process.execPath, ["--input-type=module", "-e", 'import { dev } from "astro"; await dev({ root: process.cwd(), server: { host: "127.0.0.1", port: 4361 }, devToolbar: { enabled: false } });'], {
      cwd, detached: true, env: { ...process.env, PUBLIC_APP_ENV: "development", TWE_CONTENT_SNAPSHOT: "", ASTRO_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", chunk => { logs += chunk; });
    server.stderr.on("data", chunk => { logs += chunk; });
  }
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* owned server starting */ }
    if (i === 59) throw new Error(logs.slice(-2000));
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", hasTouch: width < 768 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + "/packages", { waitUntil: "networkidle" });
    const publicConsent = page.getByRole("button", { name: "Essential only", exact: true });
    if (await publicConsent.isVisible()) await publicConsent.click();
    await page.getByRole("status").filter({ hasText: "4 entries shown" }).waitFor();
    assert.equal(await page.locator("[data-collection-item]").count(), 4);
    const tickets = page.locator("[data-collection-item] .twe-package-ticket");
    assert.equal(await tickets.count(), 4, "All published packages render as tickets");
    assert.equal(await tickets.locator(".tilted-card__img").count(), 4,
      "Each package retains its approved photograph");
    assert.equal(await tickets.locator(".twe-ticket__barcode").count(), 4,
      "Each package has the ticket stub design");
    assert.equal(await tickets.locator(".twe-ticket--front h2 a").count(), 4,
      "All ticket fronts expose direct native package links");
    const fieldStyle = await page.getByRole("button", { name: "Destination", exact: true }).evaluate(element => {
      const style = getComputedStyle(element);
      return { border: parseFloat(style.borderTopWidth), font: parseFloat(style.fontSize) };
    });
    assert.ok(fieldStyle.border >= 1);
    assert.ok(fieldStyle.font >= 16);
    assert.equal(await page.locator(".closing-scene").count(), 1);
    assert.equal(await page.locator(".cinematic-enquiry").count(), 1);
    assert.equal(await page.locator("footer.twe-public-footer").count(), 1);
    assert.equal(await page.locator(".closing-scene__image").evaluate(element => getComputedStyle(element).objectFit),
      "cover");
    assert.equal(await page.locator(".closing-scene__image").evaluate(element=>getComputedStyle(element).objectPosition),width<=760?'50% 50%':'50% 60%','Approved responsive footer crop remains the default');
    await page.getByRole("button", { name: "Occasion", exact: true }).click();
    await page.getByRole("option", { name: "Family", exact: true }).click();
    await page.getByText("No entries match. Clear the filters to see everything.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Occasion", exact: true }).click();
    await page.getByRole("option", { name: "All occasions", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "4 entries shown" }).waitFor();
    await page.screenshot({ path: path.join(output, `approved-packages-${width}.png`), fullPage: true });
    const firstTicket = tickets.first().locator(".tilted-card");
    await firstTicket.scrollIntoViewIfNeeded();
    await page.waitForFunction(element => !element.closest("astro-island")?.hasAttribute("ssr"), await firstTicket.elementHandle());
    const frontToggle = firstTicket.locator(".twe-ticket--front .twe-ticket__flip");
    const backToggle = firstTicket.locator(".twe-ticket--back .twe-ticket__flip");
    if (width < 768) await frontToggle.tap();
    else {
      await firstTicket.hover();
      await expect(firstTicket).toHaveAttribute("data-flipped", "");
      await page.mouse.move(0, 0);
      await expect(firstTicket).not.toHaveAttribute("data-flipped");
      await frontToggle.press("Enter");
    }
    await expect(firstTicket).toHaveAttribute("data-flipped", "");
    await expect(firstTicket.locator(".twe-ticket--back .twe-ticket__description")).toContainText("Zanzibar");
    if (width < 768) await backToggle.tap();
    else await backToggle.press("Enter");
    await expect(firstTicket).not.toHaveAttribute("data-flipped");
    if (width < 768) await firstTicket.locator(".twe-ticket--front h2 a").tap();
    else await firstTicket.locator(".twe-ticket--front h2 a").press("Enter");
    await page.waitForURL("**/packages/zanzibar");
    await page.getByRole("heading", { name: "Zanzibar", exact: true }).waitFor();
    // The itinerary uses the page scroll, not a nested scroll window.
    const itinerary = page.locator(".twe-package-itinerary[role=list]");
    const days = itinerary.locator('[role="listitem"]');
    // The surrounding acceptance suite defaults to reduced motion. Test the
    // actual reveal in normal-motion mode before verifying the accessible fallback.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await days.first().evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    assert.equal(await days.count(), 6);
    await expect(itinerary).toContainText("Arrive on the north coast");
    await expect(itinerary).toContainText("Homeward");
    await page.waitForFunction(() => {
      const island = document.querySelector("#package-itinerary astro-island");
      return Boolean(island && !island.hasAttribute("ssr"));
    }, null, { timeout: 20000 });
    await days.first().evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(days.first()).toHaveAttribute("data-revealed", "");
    assert.equal(await itinerary.evaluate(el => getComputedStyle(el).overflowY), "visible",
      "The itinerary uses normal page flow instead of a nested scroll container");
    await days.last().evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(days.last()).toHaveAttribute("data-revealed", "");
    await expect(days.first()).toHaveAttribute("data-connected", "");
    await expect(days.first()).not.toHaveAttribute("data-revealed");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(days.last().locator(".twe-package-itinerary__entry")).toHaveCSS("animation-name", "none");
    await expect(days.last().locator(".twe-package-itinerary__entry")).toHaveCSS("opacity", "1");
    await expect(days.first()).not.toHaveAttribute("data-revealed");
    await expect(days.last()).not.toHaveAttribute("data-revealed");
    // Keep the remainder of the acceptance suite in its original reduced-motion mode.
    // Masonry hydrates after its island becomes visible; its SSR gallery links
    // remain readable and clickable while the layout and images load.
    const gallery = page.locator(".twe-package-gallery");
    await gallery.locator("astro-island").scrollIntoViewIfNeeded();
    const firstPhoto = gallery.locator(".masonry__item [data-card]").first();
    await firstPhoto.waitFor({ state: "visible", timeout: 20000 });
    assert.equal(await gallery.locator(".masonry__item").count(), 3);
    await firstPhoto.click();
    const lightbox = page.locator(".masonry-lightbox[role=dialog]");
    await lightbox.waitFor();
    await expect(lightbox.locator("[data-box-image]")).toHaveAttribute(
      "src", "/media/zanzibar-beach-club-b60ec1e6297a-1280.webp"
    );
    await page.keyboard.press("ArrowRight");
    await expect(lightbox.locator("[data-box-image]")).toHaveAttribute(
      "src", "/media/zanzibar-pool-da78a2948608-1242.webp"
    );
    await page.keyboard.press("Escape");
    await lightbox.waitFor({ state: "detached" });
    await expect(firstPhoto).toBeFocused();
    await page.getByText("Reference month: June 2027", { exact: true }).waitFor();
    const quoteLinks = page.getByRole("link", { name: "Check dates & Get a Quote", exact: true });
    await quoteLinks.first().waitFor();
    assert.equal(await quoteLinks.count(), 1, "The updated package detail has one accessible quote CTA at every viewport");
    assert.equal(await quoteLinks.first().getAttribute("href"), "?package=zanzibar#plan",
      "The quote CTA points to the shared enquiry form with validated package context");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-package-detail-${width}.png`), fullPage: true });
    await page.goto(origin + "/packages/singapore?package=singapore#plan", { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Price coming soon", exact: true }).waitFor();
    assert.equal(await page.locator(".package-tiers").innerText().then(text => /GHS/.test(text)), false);
    let submissions = 0;
    let firstSubmissionId;
    await page.route("**/api/public/enquiries", async route => {
      const headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Request-Id",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      submissions++;
      const body = route.request().postDataJSON();
      assert.equal(body.questionnaireId, undefined);
      assert.equal(body.entryType, "package");
      assert.equal(body.context.packageId, "4740cb7b-fded-4c68-a12d-aa9a73a2ba03");
      assert.equal(body.context.packageTitle, "Singapore");
      assert.equal(body.destination, "Singapore");
      assert.equal(body.travellers, 2);
      assert.equal(body.name, "Synthetic Browser Traveller");
      assert.equal(body.consent, true);
      assert.ok(body.submissionId);
      if (width === 390 && submissions === 1) {
        firstSubmissionId = body.submissionId;
        // An ambiguous 2xx response must never be treated as a confirmed enquiry.
        return route.fulfill({ status: 200, headers, contentType: "application/json",
          body: JSON.stringify({ ok: true, data: { status: "pending" }, meta: { requestId: "synthetic-unconfirmed" } }) });
      }
      if (width === 390) assert.equal(body.submissionId, firstSubmissionId, "Retry preserves the original idempotency key");
      await route.fulfill({ status: 201, headers, contentType: "application/json",
        body: JSON.stringify({ ok: true,
          data: { inquiryId: "30000000-0000-4000-8000-000000000099", status: "received", replayed: false },
          meta: { requestId: "synthetic-browser-only" } }) });
    });
    const form = page.locator(".public-enquiry-form");
    await form.getByText("Enquiring about Singapore", { exact: true }).waitFor();
    assert.equal(await form.getByLabel("Approximate total budget (optional)").count(), 0,
      "Package enquiries must not ask for a budget");
    await form.getByLabel("When would you like to travel?").fill("Exploring next year");
    await form.getByLabel("Travellers").fill("2");
    await form.getByLabel("Your name").fill("Synthetic Browser Traveller");
    await form.getByLabel("WhatsApp number").fill("+233200000000");
    await form.getByLabel("Email").fill("browser@example.invalid");
    await form.getByLabel(/I agree that Travel With Ease/).check();
    const sendEnquiry = form.getByRole("button", { name: "Send enquiry", exact: true });
    const confirmation = page.getByRole("dialog", { name: "Enquiry received", exact: true });
    await sendEnquiry.click();
    if (width === 390) {
      const toast = page.locator(".ui-toast-viewport--twe .ui-toast--error");
      await expect(toast).toBeVisible();
      await expect(toast).toContainText("Enquiry not confirmed");
      await expect(toast).toHaveAttribute("data-expanded", "true");
      await expect(confirmation).toHaveCount(0);
      await expect(form.getByLabel("Your name")).toHaveValue("Synthetic Browser Traveller");
      await expect(form.getByRole("alert").filter({ hasText: "The service did not confirm your enquiry" })).toBeVisible();
      await expect(sendEnquiry).toBeEnabled();
      const placement = await toast.evaluate(node => {
        const viewport = node.closest(".ui-toast-viewport--twe");
        const capsule = node.querySelector(".ui-toast__capsule").getBoundingClientRect();
        const copy = node.querySelector(".ui-toast__copy").getBoundingClientRect();
        const rect = viewport.getBoundingClientRect();
        return { position: getComputedStyle(viewport).position, right: innerWidth - rect.right,
          bottom: innerHeight - rect.bottom, expandsUp: copy.bottom <= capsule.top + 1, width: rect.width };
      });
      assert.equal(placement.position, "fixed");
      assert.ok(placement.right >= 0 && placement.right <= 32 && placement.bottom >= 16 && placement.bottom <= 120);
      assert.ok(placement.expandsUp && placement.width <= width, "Toast expands above its bottom-right capsule");
      await toast.getByRole("button", { name: "Dismiss notification" }).click();
      await expect(toast).toHaveCount(0);
      await sendEnquiry.click();
    }
    await expect(confirmation).toBeVisible();
    assert.equal(submissions, width === 390 ? 2 : 1);
    await expect(confirmation).toContainText("Reference 30000000");
    await expect(confirmation).toContainText("This is not a booking.");
    await expect(page.locator(".ui-toast-viewport--twe .ui-toast")).toHaveCount(0);
    await confirmation.getByRole("button", { name: "Close", exact: true }).click();
    await expect(confirmation).toHaveCount(0);

    const continuationToken = `v1.${"x".repeat(100)}`;
    let completions = 0;
    await page.route("**/api/public/enquiries/continuation/context", route => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: {
        inquiryId: "30000000-0000-4000-8000-000000000099",
        contact: { name: "Synthetic Browser Traveller", phone: "+233200000000", email: "browser@example.invalid" },
        entryType: "package", context: { packageId: "4740cb7b-fded-4c68-a12d-aa9a73a2ba03", packageTitle: "Singapore" },
        expiresAt: "2026-11-27T10:00:00.000Z",
      }, meta: { requestId: "synthetic-context" } }),
    }));
    await page.route("**/api/public/enquiries/continuation/complete", route => {
      completions++;
      const body = route.request().postDataJSON();
      assert.equal(body.continuationToken, continuationToken);
      assert.equal(body.questionnaireId, "twe-smart-enquiry");
      assert.equal(body.questionnaireVersion, "2026-11-21.1");
      assert.equal(body.answers["541981576"], "Singapore");
      assert.equal(body.answers["2025794352"], "Flexible dates");
      assert.equal(body.contact.email, "browser@example.invalid");
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true,
        data: { inquiryId: "30000000-0000-4000-8000-000000000099", status: "completed", replayed: false },
        meta: { requestId: "synthetic-completion" } }) });
    });
    await page.goto(`${origin}/plan-your-trip#continue=${continuationToken}`, { waitUntil: "domcontentloaded" });
    const wizard = page.locator(".smart-enquiry-form");
    await wizard.getByText("Adding details for Singapore", { exact: true }).waitFor();
    await wizard.getByLabel("Destination(s) you are considering").fill("Singapore");
    const departure = wizard.getByRole("button", { name: "Departure date", exact: true });
    const returning = wizard.getByRole("button", { name: "Return date", exact: true });
    await expect(departure).toBeVisible();
    await expect(returning).toBeVisible();
    await departure.click();
    await expect(page.locator(".ui-date-field__popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await wizard.getByLabel("My dates are flexible").check();
    // Flexible dates keep an optional range and ask how flexible (28 December 2026).
    await expect(wizard.getByRole("button", { name: "Departure date (optional)", exact: true })).toBeEnabled();
    await expect(wizard.getByRole("button", { name: "Return date (optional)", exact: true })).toBeEnabled();
    await expect(wizard.getByLabel("How flexible? (optional)")).toBeVisible();
    await wizard.getByLabel("Leisure/Holiday").check();
    await wizard.getByLabel(/How many people are currently planning to travel/).fill("2");
    await wizard.getByLabel("No", { exact: true }).check();
    await wizard.getByRole("button", { name: /Continue/ }).click();
    await wizard.getByRole("button", { name: /Continue/ }).click();
    await wizard.getByLabel(/I agree that Travel With Ease/).check();
    await wizard.getByRole("button", { name: "Submit", exact: true }).click();
    await page.getByText("Trip details received", { exact: true }).waitFor();
    assert.equal(completions, 1);
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.goto(origin + "/plan-your-trip", { waitUntil: "domcontentloaded" });
    await page.getByText("This private link is unavailable", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Send a new enquiry", exact: true }).getAttribute("href"), "/#plan");
    assert.match(await page.getByRole("link", { name: "Talk to us on WhatsApp", exact: true }).getAttribute("href"), /^https:\/\/wa\.me\//);
    await page.goto(origin + "/services", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".service-panel").count(), 4);
    assert.equal(await page.locator(".service-panel").first().evaluate(element => getComputedStyle(element).boxShadow), "none");
    assert.equal(await page.locator(".service-panel__photo").first().evaluate(element => getComputedStyle(element).boxShadow), "none");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-services-${width}.png`), fullPage: true });
    await page.locator(".service-panel").first().click({ position: { x: 25, y: 50 } });
    await page.waitForURL("**/services/travel-readiness-session");
    await page.getByRole("heading", { name: "Travel Readiness Session", exact: true }).waitFor();
    assert.equal(await page.locator(".service-detail__fee").innerText(), "GH₵400");
    assert.equal(await page.getByRole("link", { name: "Enquire about this service", exact: true }).getAttribute("href"),
      "?service=travel-readiness-session#plan");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-service-detail-${width}.png`), fullPage: true });
    for (const slug of ["full-trip-planning", "premium-concierge", "group-trip-planning"]) {
      const response = await page.request.get(origin + "/services/" + slug);
      assert.equal(response.status(), 200);
      assert.match(await response.text(), /service-detail__fee/);
    }
    await page.goto(origin + "/how-it-works", { waitUntil: "networkidle" });
    const bookingTab = page.getByRole("tab", { name: "Booking a package", exact: true });
    const planningTab = page.getByRole("tab", { name: "Planning a trip with us", exact: true });
    await bookingTab.waitFor();
    assert.equal(await bookingTab.getAttribute("aria-selected"), "true");
    assert.equal(await page.locator("#package-booking .planning-flow__steps li").count(), 5);
    await expect(page.locator("#package-booking .planning-flow__steps li").nth(4)).toContainText("Travel with your pack");
    assert.equal(await page.locator("#trip-planning .planning-flow__steps li").count(), 4);
    assert.equal(await page.getByRole("link", { name: "Explore the Nairobi package", exact: true }).getAttribute("href"), "/packages/nairobi");
    assert.equal(await page.getByRole("link", { name: "Read the package terms", exact: true }).getAttribute("href"), "/terms#package-terms");
    assert.match(await page.locator("#package-booking").innerText(), /No budget needed/);
    await planningTab.click();
    assert.equal(await planningTab.getAttribute("aria-selected"), "true");
    await expect(page.locator("#trip-planning")).toBeVisible();
    await expect(page.locator("#package-booking")).toBeHidden();
    await expect(page.locator("#trip-planning")).toContainText("60% for group trips");
    assert.equal(await page.getByRole("link", { name: "Read the planning terms", exact: true }).getAttribute("href"), "/terms#planning-terms");
    await planningTab.press("ArrowLeft");
    assert.equal(await bookingTab.getAttribute("aria-selected"), "true");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-process-${width}.png`), fullPage: true });
    await page.goto(origin + "/terms", { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("#planning-terms").count(), 1);
    assert.equal(await page.locator("#package-terms").count(), 1);
    await page.goto(origin + "/journal", { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("[data-collection-item]").count(), 8,
      "The Journal contains seven published Travel Tips and one Kenya Trip Story");
    assert.equal(await page.locator('[data-collection-item][data-category="Travel tip"]').count(), 7);
    assert.equal(await page.locator('[data-collection-item][data-category="Trip story"]').count(), 1);
    assert.equal(await page.locator('[data-collection-item][data-series="Before you fly"]').count(), 5);
    assert.equal(await page.locator('[data-collection-item][data-series="Visas and entry"]').count(), 2);
    assert.equal(await page.getByText(/Demonstration editorial/).count(), 0);
    assert.equal(await page.locator(".journal-landing__hero").count(), 1, "Featured Journal story is present");
    assert.equal(await page.locator(".journal-landing__rail-item").count(), 3, "Three linked stories appear beside the feature");
    assert.equal(await page.locator(".journal-landing__archive-grid [data-collection-item]").count(), 8);
    await page.locator(".journal-landing__story-link").first().click();
    await page.waitForURL("**/journal/*");
    assert.equal(await page.locator(".journal-detail__sidebar").count(), 1);
    assert.ok(await page.locator(".journal-detail__related-item").count() >= 1, "Related articles come from the published CMS");
    assert.equal(await page.locator(".journal-detail__facts").count(), 1);
    assert.equal(await page.locator(".journal-detail__planning a[href='/packages']").count(), 1);
    const paragraphs = page.locator(".journal-detail__content > p");
    assert.ok(await paragraphs.count() >= 1, "Journal body remains readable");
    for (const paragraph of await paragraphs.all()) {
      const font = await paragraph.evaluate(el => {
        const style = getComputedStyle(el);
        return { family: style.fontFamily, size: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight) };
      });
      assert.match(font.family, /Quicksand/, "Long-form articles use the TWE body font");
      assert.ok(font.size >= 16, "Journal body is at least 16px");
      assert.ok(font.lineHeight >= 1.55 * font.size, "Journal reading retains generous line spacing");
    }
    assert.match(
      await page.locator(".journal-detail__header h1").evaluate(el => getComputedStyle(el).fontFamily),
      /Poiret One/,
      "Article headings use the TWE display font"
    );
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-journal-reading-${width}.png`), fullPage: true });
    await page.goto(origin + "/", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".public-enquiry-form").count(), 1);
    assert.equal(await page.getByText(/placeholder|Online enquiry.*not available|Enquiry availability/i).count(), 0);
    assert.equal(await page.locator('.travel-footprint svg [data-country-detail]').count(), 21);
    await page.getByRole("button", { name: "United Kingdom: 25+ visits", exact: true }).first().focus();
    await page.keyboard.press("Enter");
    await page.locator(".footprint-detail").filter({ hasText: "United Kingdom: 25+ visits" }).waitFor();
    assert.equal(await page.locator('[aria-label="Travel tips"] article').count(), 3);
    const travellerReviews = page.locator("#traveller-reviews");
    await travellerReviews.getByRole("heading", { name: "What Travellers Say" }).waitFor();
    assert.equal(await travellerReviews.locator("article").count(), 3,
      "The homepage renders three anonymous traveller testimonials");
    assert.equal(await travellerReviews.locator("img").count(), 0,
      "Reviewer portraits are not included");
    const reviewPreview = travellerReviews.locator("article").nth(1).locator("blockquote");
    await expect(reviewPreview).toContainText("Kenya Airways cancellation");
    const readMoreButtons = travellerReviews.getByRole("button", { name: "Read more", exact: true });
    await expect(readMoreButtons).toHaveCount(3);
    await expect(travellerReviews.locator("dialog")).toHaveCount(3);
    assert.equal(await reviewPreview.evaluate(el => getComputedStyle(el).webkitLineClamp), "6",
      "Review previews use a consistent ellipsis clamp");
    await readMoreButtons.nth(1).click();
    const reviewDialog = travellerReviews.locator("dialog").nth(1);
    await expect(reviewDialog).toBeVisible();
    await expect(reviewDialog).toContainText("One thing I would suggest");
    await reviewDialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(reviewDialog).not.toBeVisible();
    await expect(readMoreButtons.nth(1)).toBeFocused();
    if (width <= 900) {
      const dots = travellerReviews.locator("[data-review-jump]");
      assert.equal(await dots.count(), 3);
      await dots.nth(2).click();
      await expect(dots.nth(2)).toHaveAttribute("aria-current", "true");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `approved-home-${width}.png`), fullPage: true });
    const featuredTickets = page.locator(".featured-journeys__card .twe-package-ticket");
    assert.equal(await featuredTickets.count(), 2, "Homepage shows both published featured package tickets");
    const featuredTicket = featuredTickets.first();
    await featuredTicket.scrollIntoViewIfNeeded();
    await page.waitForFunction(element => !element.closest("astro-island")?.hasAttribute("ssr"), await featuredTicket.elementHandle());
    if (width < 768) await featuredTicket.locator(".twe-ticket--front h3 a").tap();
    else {
      await page.mouse.move(0, 0);
      await expect(featuredTicket.locator(".tilted-card")).not.toHaveAttribute("data-flipped");
      await featuredTicket.locator(".twe-ticket--front h3 a").press("Enter");
    }
    await page.waitForURL("**/packages/zanzibar");
    assert.deepEqual(errors, []);
    await context.close();
  }
  const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  const published = await noJs.newPage();
  await published.goto(origin + "/packages");
  assert.equal(await published.locator("[data-collection-item]").count(), 4);
  await published.goto(origin + "/packages/nairobi");
  assert.equal(await published.locator(".twe-package-itinerary [role=listitem]").count(), 4,
    "All four Nairobi itinerary days remain readable without scripting");
  assert.equal(await published.locator(".twe-package-gallery__fallback a").count(), 3,
    "Approved package photographs remain accessible as native links without scripting");
  await expect(published.locator(".twe-package-itinerary")).toContainText("Arrive in Nairobi");
  await published.goto(origin + "/how-it-works");
  assert.equal(await published.locator("#package-booking .planning-flow__steps li").count(), 5);
  assert.equal(await published.locator("#trip-planning .planning-flow__steps li").count(), 4);
  await published.getByRole("link", { name: "Explore the Nairobi package", exact: true }).click();
  assert.equal(new URL(published.url()).pathname, "/packages/nairobi");
  await published.goto(origin + "/services");
  await published.locator("#service-2 h2 a").click();
  assert.equal(new URL(published.url()).pathname, "/services/full-trip-planning");
  await published.close();
  await noJs.close();
  console.log(JSON.stringify({ passed: true, widths: [320, 390, 768, 1440], noJavaScript: true, screenshots: output, scope: "Local synthetic Astro pages; no provider or real enquiry requests" }));
} finally {
  await browser?.close();
  if (server) { try { process.kill(-server.pid, "SIGTERM"); } catch { /* already closed */ } }
}
