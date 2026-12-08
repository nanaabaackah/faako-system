// Real public routes and components. All external requests and submissions blocked.
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const accessibilityRequire = createRequire(new URL("../../reebs-website/package.json", import.meta.url));
const axe = createRequire(accessibilityRequire.resolve("axe-playwright")).resolve("axe-core/axe.min.js");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const directory = await mkdtemp(path.join(tmpdir(), "twe-redesign-"));
const origin = "http://127.0.0.1:4359";
let logs = "", browser;
const server = spawn(process.execPath, ["--input-type=module", "-e",
  'import { dev } from "astro"; await dev({root:process.cwd(),server:{host:"127.0.0.1",port:4359},devToolbar:{enabled:false}});'], {
  cwd, detached: true, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1",
    PUBLIC_APP_ENV: "development", TWE_CONTENT_SNAPSHOT: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", chunk => { logs += chunk; });
server.stderr.on("data", chunk => { logs += chunk; });
try {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* Owned server starting. */ }
    if (attempt === 59) throw new Error(logs.slice(-2000));
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  browser = await chromium.launch({headless:true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<768,reducedMotion:"reduce"});
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET" || url.pathname.startsWith("/api/")) return route.abort();
      return route.continue();
    });
    await page.goto(origin, {waitUntil:"networkidle"});
    await page.getByRole("button",{name:"Essential only",exact:true}).click();
    // Navigation: icon only, borderless panel, one vertical column at <=900px.
    const menu = page.getByRole("button", {name:"Menu", exact:true});
    const primaryNav = page.locator("#primary-navigation");
    if (width <= 900) {
      assert.equal(await menu.isVisible(), true);
      assert.equal(await menu.innerText(), "", "Mobile toggle has an SVG, not visible Menu text");
      assert.equal(await menu.locator('svg[aria-hidden="true"]').count(), 2);
      assert.equal(await menu.getAttribute("aria-expanded"), "false");
      assert.equal(await primaryNav.isVisible(), false);
      assert.equal(await menu.evaluate(el=>getComputedStyle(el).borderTopWidth), "0px");
      await menu.click();
      assert.equal(await menu.getAttribute("aria-expanded"), "true");
      assert.equal(await menu.locator(".menu-toggle__close").isVisible(), true);
      assert.equal(await primaryNav.isVisible(), true);
      assert.equal(await primaryNav.evaluate(el=>getComputedStyle(el).flexDirection), "column");
      assert.equal(await primaryNav.evaluate(el=>getComputedStyle(el).borderTopWidth), "0px");
      assert.equal(await primaryNav.locator(".header-links").evaluate(el=>getComputedStyle(el).flexDirection), "column");
      assert.equal(await primaryNav.evaluate(el=>getComputedStyle(el).position), "fixed");
      const menuSize = await primaryNav.boundingBox();
      assert.ok(menuSize.width >= width - 1, "Open menu spans the viewport");
      assert.equal(await primaryNav.evaluate(el=>getComputedStyle(el).backgroundColor), "rgb(1, 12, 51)");
      assert.equal(await page.locator("body").evaluate(el=>getComputedStyle(el).overflow), "hidden",
        "Open mobile menu prevents document scrolling");
      const mobileLabels = await primaryNav.locator(".header-links a:visible").allTextContents();
      assert.deepEqual(mobileLabels.map(label=>label.trim()), [
        "Packages", "Services", "How It Works", "Journal", "About",
      ]);
      const firstNavLink = primaryNav.locator(".header-links a:visible").first();
      const firstNavStyle = await firstNavLink.evaluate(el=>({
        weight:getComputedStyle(el).fontWeight,
        font:getComputedStyle(el).fontFamily,
        border:getComputedStyle(el).borderBottomWidth,
      }));
      assert.equal(firstNavStyle.weight, "800");
      assert.match(firstNavStyle.font, /Inter/);
      assert.equal(firstNavStyle.border, "1px");
      const menuCta = primaryNav.locator(".nav-cta");
      assert.equal(await menuCta.evaluate(el=>getComputedStyle(el).backgroundColor), "rgb(216, 181, 106)");
      assert.equal(await menuCta.evaluate(el=>getComputedStyle(el).fontWeight), "800");
      assert.ok((await primaryNav.locator(".nav-actions").boundingBox()).width >= width - 72,
        "CTA and reserved search slot fill the menu width");
      assert.ok((await menuCta.boundingBox()).width >= width - 144,
        "Gold CTA remains generous beside the reserved search slot");
      const menuLinks = primaryNav.locator("a:visible");
      const boxes = await Promise.all((await menuLinks.all()).map(link=>link.boundingBox()));
      for (let i = 1; i < boxes.length; i++) {
        assert.ok(boxes[i].y >= boxes[i-1].y + boxes[i-1].height - 1, "Mobile links stack vertically without overlap");
      }
      await menuLinks.first().focus();
      await page.keyboard.press("Escape");
      assert.equal(await menu.getAttribute("aria-expanded"), "false");
      assert.equal(await primaryNav.isVisible(), false);
      assert.notEqual(await page.locator("body").evaluate(el=>getComputedStyle(el).overflow), "hidden",
        "Closing mobile menu restores document scrolling");
      assert.equal(await menu.evaluate(el=>el===document.activeElement),true,"Escape returns focus to the icon");
    } else {
      assert.equal(await menu.isVisible(), false, "Desktop navigation does not show a menu toggle");
    }
    const header = page.locator(".site-header");
    const goldLogo = header.locator(".brand__wordmark--gold");
    const scrollSymbol = header.locator(".brand__symbol--scrolled");
    // The trigger is intentionally removed from the accessibility tree while
    // hidden, so address its stable data hook until the scrolled state exposes it.
    const searchTrigger = header.locator("[data-site-search-open]");
    assert.equal(await goldLogo.isVisible(), true, "Unscrolled header uses the gold wordmark");
    assert.equal(await scrollSymbol.isVisible(), false, "Dark-mode symbol is reserved for the scrolled state");
    assert.equal(await searchTrigger.isVisible(), false, "Search stays hidden in the initial transparent navbar");
    const reservedSearchWidth = await searchTrigger.evaluate(el =>
      el.offsetWidth || Number.parseFloat(getComputedStyle(el).width),
    );
    assert.ok(reservedSearchWidth >= 44, "Hidden search retains a stable navbar slot");
    if (width <= 900) {
      assert.ok((await goldLogo.boundingBox()).width <= 118, "Mobile gold logo is compact");
    }
    if (width <= 600) {
      const actions = page.locator(".cinematic-hero__actions > .twe-content-link");
      assert.equal(await actions.count(), 2);
      const first = await actions.nth(0).boundingBox();
      const second = await actions.nth(1).boundingBox();
      assert.ok(first && second && second.y >= first.y + first.height, "Hero actions stack on small screens");
      assert.ok(first.width >= 0.8 * width && second.width >= 0.8 * width,
        "Hero actions have generous mobile width");
      assert.ok(Math.abs(first.width - second.width) <= 1,
        "Hero actions share an equal width");
    }
    assert.equal(await page.locator(".cinematic-hero").count(),1);
    const heroTextColors = await page.locator(".cinematic-hero").evaluate(el=>({
      heading:getComputedStyle(el.querySelector("h1")).color,
      paragraph:getComputedStyle(el.querySelector(".cinematic-hero__copy > p")).color,
      signature:getComputedStyle(el.querySelector(".hero-signature")).color,
    }));
    assert.equal(heroTextColors.heading, "rgb(244, 237, 227)");
    assert.equal(heroTextColors.paragraph, "rgb(244, 237, 227)");
    assert.equal(heroTextColors.signature, "rgb(216, 181, 106)");
    const heroFont = await page.locator(".cinematic-hero h1").evaluate(el=>({
      family:getComputedStyle(el).fontFamily,
      weight:getComputedStyle(el).fontWeight,
      stroke:getComputedStyle(el).webkitTextStrokeWidth,
    }));
    assert.match(heroFont.family, /Poiret One/);
    assert.equal(heroFont.weight, "400");
    assert.ok(parseFloat(heroFont.stroke) >= 0.4, "Poiret headings are optically strengthened");
    const signatureFont = await page.locator(".hero-signature").evaluate(el => ({
      family:getComputedStyle(el).fontFamily,
      stroke:getComputedStyle(el).webkitTextStrokeWidth,
    }));
    assert.match(signatureFont.family, /Sassy Frass/);
    assert.equal(parseFloat(signatureFont.stroke), 0, "Signature remains handwritten without outlined stroke");
    const signatureLayout = await page.locator(".hero-signature").evaluate(el => {
      const signature = el.getBoundingClientRect();
      const copy = el.closest(".cinematic-hero__copy").getBoundingClientRect();
      return { signatureWidth: signature.width, copyWidth: copy.width };
    });
    assert.ok(signatureLayout.copyWidth >= width * 0.84,
      "Hero copy uses the full padded hero width instead of a narrow text column");
    assert.ok(Math.abs(signatureLayout.signatureWidth - signatureLayout.copyWidth) <= 1,
      "A Little More You spans the available hero copy width");
    const editorialFont = await page.locator(".journey-introduction h2").evaluate(el => ({
      family:getComputedStyle(el).fontFamily,
      weight:getComputedStyle(el).fontWeight,
      stroke:getComputedStyle(el).webkitTextStrokeWidth,
    }));
    assert.match(editorialFont.family, /Poiret One/);
    assert.equal(editorialFont.weight, "400");
    assert.ok(parseFloat(editorialFont.stroke) > 0);
    const signatureSize = await page.locator(".hero-signature").evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    assert.ok(signatureSize >= (width <= 480 ? 68 : 64), "Signature is visibly larger");
    if (width <= 480) {
      const signature = page.locator(".hero-signature");
      const signatureBox = await signature.boundingBox();
      const viewportWidth = page.viewportSize().width;
      assert.ok(signatureBox && signatureBox.x >= 0 && signatureBox.x + signatureBox.width <= viewportWidth + 1,
        "Larger mobile signature fits within viewport");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        "Larger handwritten signature must not cause horizontal page overflow");
    }
    const lightSection = page.locator(".journey-introduction");
    if (await lightSection.count()) {
      const lightColors = await lightSection.evaluate(el => ({
        heading:getComputedStyle(el.querySelector("h2")).color,
        paragraph:getComputedStyle(el.querySelector("p")).color,
      }));
      assert.equal(lightColors.heading, "rgb(1, 12, 51)");
      assert.equal(lightColors.paragraph, "rgb(93, 99, 114)");
    }
    // Option A is scoped to four homepage sections; the protected packages,
    // travel footprint, hero, navigation, and closing/footer remain present.
    const about = page.locator(".journey-introduction--option-a");
    assert.equal(await about.count(), 1);
    assert.equal(await about.locator("h2").count(), 1);
    assert.equal(await about.locator(".journey-introduction__photo").count(), 1,
      "About uses the approved published photo");
    const cards = page.locator(".home-services--option-a .home-services__row");
    assert.equal(await cards.count(), 4, "Keep all four published service choices");
    assert.equal(await page.locator(".home-services--option-a .home-services__fee").count(), 4,
      "Keep service prices in simple cards");
    assert.equal(await page.locator(".home-services--option-a .twe-package-ticket, .home-services--option-a .tilted-card").count(), 0,
      "Services must no longer use the ticket treatment");
    assert.equal(await page.locator(".home-services--option-a .home-services__photo").count(), 1,
      "Keep the approved editorial service photo");
    const serviceBoxes = await Promise.all((await cards.all()).map(el => el.boundingBox()));
    assert.ok(serviceBoxes.every(Boolean));
    if (width <= 480) {
      assert.ok(serviceBoxes.slice(1).every(box => Math.abs(box.x - serviceBoxes[0].x) < 1),
        "Service choices remain single-column on small phones");
    } else {
      assert.ok(Math.abs(serviceBoxes[1].y - serviceBoxes[0].y) < 1 &&
        Math.abs(serviceBoxes[2].x - serviceBoxes[0].x) < 1,
        "Services remain a restrained two-column grid");
    }
    assert.equal(await cards.first().locator("h3 .twe-content-link").getAttribute("href"),
      "/services/travel-readiness-session", "Plain service cards retain native detail links");
    const featured = page.locator(".featured-journeys .featured-journeys__card");
    assert.equal(await featured.count(), 2, "Only the two featured published packages appear on home");
    const ticketStyles = await featured.evaluateAll(rows => rows.map(row => {
      const ticket = row.querySelector(".twe-package-ticket");
      const body = ticket?.querySelector(".tilted-card__body");
      const front = ticket?.querySelector(".tilted-card__front");
      const back = ticket?.querySelector(".tilted-card__back");
      const title = ticket?.querySelector(".twe-ticket--front h3 a");
      const fee = ticket?.querySelector(".twe-ticket--front .twe-ticket__fee");
      const backTitle = ticket?.querySelector(".twe-ticket--back h3");
      const titleBox = title?.getBoundingClientRect();
      return {
        opacity:body && getComputedStyle(body).opacity,
        frontMask:front && getComputedStyle(front).maskImage,
        backMask:back && getComputedStyle(back).maskImage,
        titleColor:title && getComputedStyle(title).color,
        priceColor:fee && getComputedStyle(fee).color,
        priceValueColor:fee && getComputedStyle(fee.querySelector("[data-money-value]") ?? fee).color,
        backTitleColor:backTitle && getComputedStyle(backTitle).color,
        backSurface:backTitle && getComputedStyle(backTitle.closest(".twe-ticket--back")).backgroundColor,
        titleWidth:titleBox?.width ?? 0, titleHeight:titleBox?.height ?? 0
      };
    }));
    assert.equal(ticketStyles.length, 2);
    for (const ticket of ticketStyles) {
      assert.equal(ticket.opacity, "1", "Package ticket cannot start transparent");
      assert.equal(ticket.frontMask, "none", "Package ticket front must never be masked away");
      assert.equal(ticket.backMask, "none", "Package ticket back must never be masked away");
      assert.equal(ticket.titleColor, "rgb(244, 237, 227)", "Package title must contrast with navy");
      assert.equal(ticket.priceColor, "rgb(216, 181, 106)", "Price must be TWE gold");
      assert.equal(ticket.priceValueColor, "rgb(216, 181, 106)", "Currency text must also be gold");
      assert.equal(ticket.backTitleColor, "rgb(244, 237, 227)", "Reverse title must contrast with navy");
      assert.ok(["rgba(1, 12, 51, 0.88)", "rgb(1, 12, 51)"].includes(ticket.backSurface), "Reverse uses dark glass or opaque navy fallback");
      assert.ok(ticket.titleWidth > 20 && ticket.titleHeight > 12, "Package heading must paint");
    }
    const firstTicket = featured.first().locator(".twe-package-ticket .tilted-card");
    await firstTicket.scrollIntoViewIfNeeded();
    const firstTicketIsland = firstTicket.locator("xpath=ancestor::astro-island[1]");
    await page.waitForFunction(element => !element.hasAttribute("ssr"), await firstTicketIsland.elementHandle());
    const front = firstTicket.locator(".twe-ticket--front");
    assert.equal((await front.locator("h3 a").textContent()).trim(), "Zanzibar");
    assert.equal(await front.locator(".twe-ticket__flip svg").count(), 1);
    if (width < 768) await front.locator(".twe-ticket__flip").tap();
    else {
      await firstTicket.hover();
      await page.waitForFunction(element => element.hasAttribute("data-flipped"), await firstTicket.elementHandle());
      await page.mouse.move(0, 0);
      await page.waitForFunction(element => !element.hasAttribute("data-flipped"), await firstTicket.elementHandle());
      await front.locator(".twe-ticket__flip").press("Enter");
    }
    await page.waitForFunction(element => element.hasAttribute("data-flipped"), await firstTicket.elementHandle());
    assert.equal(await firstTicket.getAttribute("data-flipped"), "");
    assert.equal(await firstTicket.locator(".twe-ticket--back .twe-ticket__description").count(), 1);
    if (width < 768) await firstTicket.locator(".twe-ticket--back .twe-ticket__flip").tap();
    else await firstTicket.locator(".twe-ticket--back .twe-ticket__flip").press("Enter");
    await page.waitForFunction(element => !element.hasAttribute("data-flipped"), await firstTicket.elementHandle());
    assert.equal(await firstTicket.getAttribute("data-flipped"), null);
    assert.equal(await front.locator("h3 a").getAttribute("href"), "/packages/zanzibar");
    // The homepage process uses the branded React Bits Stepper, not four static list items.
    // Scroll into view to hydrate Astro's client:visible island before asserting controls.
    const process = page.locator(".journey-process--option-a");
    // Astro islands can use display:contents; scroll to their rendered content.
    await process.locator(".journey-process__interactive").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const element = document.querySelector(".journey-process--option-a astro-island");
      return Boolean(element && !element.hasAttribute("ssr"));
    }, null, {timeout:20000});
    const journeyStepper = process.locator(".journey-process__interactive");
    const packageTab = journeyStepper.getByRole("tab", {name:"Packages",exact:true});
    const planningTab = journeyStepper.getByRole("tab", {name:"Personal Planning",exact:true});
    assert.equal(await packageTab.getAttribute("aria-selected"), "true");
    assert.equal(await planningTab.getAttribute("aria-selected"), "false");
    await planningTab.click();
    assert.equal(await planningTab.getAttribute("aria-selected"), "true");
    assert.equal(await journeyStepper.locator(".journey-process__step-copy h3").last().innerText(), "Tell us about your trip");
    await planningTab.press("ArrowLeft");
    assert.equal(await packageTab.getAttribute("aria-selected"), "true");
    assert.equal(await journeyStepper.locator(".journey-process__step-copy h3").last().innerText(), "Choose your package");

    const indicators = journeyStepper.locator(".stepper__segment");
    await indicators.first().waitFor({state:"visible",timeout:15000});
    assert.equal(await indicators.count(), 5, "Show all five published package steps");
    assert.equal(await indicators.first().getAttribute("aria-current"), "step");
    assert.equal(await journeyStepper.locator(".journey-process__step-copy h3").last().isVisible(), true);
    const next = journeyStepper.locator(".stepper__button--next");
    const back = journeyStepper.locator(".stepper__button--back");
    await next.click();
    assert.equal(await indicators.nth(1).getAttribute("aria-current"), "step",
      "Next advances to the second published planning step");
    await back.click();
    assert.equal(await indicators.first().getAttribute("aria-current"), "step",
      "Back returns to the first step");
    for (let index = 1; index < 5; index++) {
      await next.click();
      assert.equal(await indicators.nth(index).getAttribute("aria-current"), "step");
    }
    await next.click();
    const finalAction = journeyStepper.getByRole("link", {name:"Plan my trip"});
    await finalAction.waitFor({state:"visible"});
    assert.equal(await finalAction.getAttribute("href"), "#plan",
      "Completing the five package steps opens the existing enquiry CTA");
    await indicators.first().click();
    assert.equal(await indicators.first().getAttribute("aria-current"), "step",
      "Visitors can revisit the guide after completion");
    const tips = page.locator(".travel-tips--option-a");
    assert.equal(await tips.count(), 1);
    assert.equal(await tips.locator(".travel-tips__grid article").count(), 3,
      "Three published travel tips remain visible");
    if (width <= 760) {
      const tipBoxes = await Promise.all((await tips.locator(".travel-tips__grid article").all()).map(el => el.boundingBox()));
      assert.ok(tipBoxes.slice(1).every(box => Math.abs(box.x - tipBoxes[0].x) < 1),
        "Travel tips stack cleanly on mobile");
    }
    assert.equal(await page.locator("#our-world.cream-footprint .travel-footprint").count(), 1,
      "Keep the existing verified footprint section");
    assert.equal(await page.locator("#our-world .footprint-map").count(), 1,
      "Preserve the interactive map");
    assert.equal(await page.locator(".featured-journeys").count(), 1,
      "Keep the published package section");
    assert.equal(await page.locator(".closing-cta .closing-topography-fallback").count(), 1,
      "The closing CTA retains a visible static Topography fallback before lazy hydration");
    assert.equal(await page.locator(".closing-cta .mockup").count(), 0,
      "Retired device mockups do not return to the Topography CTA");
    assert.equal(await page.locator(".closing-scene").count(),1);
    assert.equal(await page.locator(".public-enquiry-form").count(),1);
    assert.equal(await page.locator("footer.twe-public-footer").count(),1);
    assert.equal(await page.locator('[href^="/demo"],[data-demo-personalised]').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await page.waitForFunction(() => scrollY === 0 && !document.querySelector(".site-header")?.classList.contains("is-scrolled"));
    await page.evaluate(()=>scrollTo(0,600));
    await page.waitForFunction(()=>document.querySelector(".site-header")?.classList.contains("is-hidden"));
    await page.evaluate(()=>scrollTo(0,450));
    await page.waitForFunction(()=>{
      const header = document.querySelector(".site-header");
      return header?.classList.contains("is-scrolled") && !header.classList.contains("is-hidden");
    });
    assert.equal(await header.evaluate(el=>getComputedStyle(el).backgroundColor), "rgb(1, 12, 51)",
      "Scrolled navbar uses brand navy");
    assert.equal(await scrollSymbol.isVisible(), true, "Scrolled navbar shows approved dark-mode symbol");
    assert.equal(await goldLogo.isVisible(), false, "Scrolled navbar hides gold wordmark");
    // Wait for the actual pill transition before checking its geometry.
    await page.waitForFunction(() => {
      const header = document.querySelector(".site-header");
      return header.getAnimations({subtree:true}).every(animation => animation.playState !== "running");
    });
    const alignment = await header.evaluate(el => {
      const logo = el.querySelector(".brand__symbol--scrolled").getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return { inset: logo.left - bounds.left, padding: parseFloat(getComputedStyle(el).paddingLeft),
        next: el.querySelector(".header-links a")?.getBoundingClientRect().left, right: logo.right };
    });
    assert.ok(Math.abs(alignment.inset - alignment.padding) <= 1, "Scrolled logo begins at the navbar's left padding");
    if (width > 900 && alignment.next !== undefined) {
      assert.ok(alignment.next >= alignment.right, "Desktop navigation does not overlap the left-aligned logo");
    }
    const logoSrc = await scrollSymbol.getAttribute("src");
    assert.equal(logoSrc, "/brand/dark mode symbol.webp");
    assert.ok((await scrollSymbol.boundingBox()).height <= 48);
    await page.locator(".site-header nav").evaluate(el => el.scrollTop = 0);
    if (width <= 900) {
      await menu.click();
      assert.equal(await primaryNav.evaluate(el=>getComputedStyle(el).backgroundColor),
        "rgb(1, 12, 51)", "Expanded scrolled nav remains navy");
    }
    assert.equal(await searchTrigger.isVisible(), true, "Scrolled navbar reveals the search action");
    assert.equal(await searchTrigger.innerText(), "", "Search is an accessible icon-only action");
    assert.equal(await searchTrigger.locator("svg[aria-hidden='true']").count(), 1,
      "Search uses the approved icon component");
    assert.equal(await searchTrigger.evaluate(el => el.offsetWidth), reservedSearchWidth,
      "Search visibility does not change its reserved width");
    const actionAlignment = await header.locator(".nav-actions").evaluate(el => {
      const search = el.querySelector(".site-search__trigger").getBoundingClientRect();
      const cta = el.querySelector(".nav-cta").getBoundingClientRect();
      return { gap: cta.left - search.right, searchCenter: search.top + search.height / 2,
        ctaCenter: cta.top + cta.height / 2 };
    });
    assert.ok(actionAlignment.gap >= 8 && actionAlignment.gap <= 12,
      "Search sits immediately beside the primary CTA");
    assert.ok(Math.abs(actionAlignment.searchCenter - actionAlignment.ctaCenter) <= 1,
      "Search and primary CTA are vertically aligned");
    if (width === 390) {
      await searchTrigger.click();
      const searchDialog = page.locator("[data-site-search]");
      const searchInput = searchDialog.locator("[data-site-search-input]");
      await searchInput.fill("zanzbar");
      assert.ok(await searchDialog.locator("[data-site-search-item]:visible").count() > 0,
        "Public search tolerates a one-character spelling error");
      assert.ok((await searchDialog.locator("[data-site-search-group]:visible").allTextContents()).some(label => label.toLowerCase() === "packages"),
        "Public search groups matching results");
      assert.equal(await searchDialog.locator("select").count(), 0, "Search does not require a category selection");
      await searchInput.fill("GiFt");
      const gift = searchDialog.getByRole("link", { name: /^Gift enquiry/ });
      assert.equal(await gift.isVisible(), true, "Mixed-case gift search discovers the enquiry form");
      assert.equal(await gift.getAttribute("href"), "/?enquiry=gift#plan");
      await searchInput.fill("zzzznotatraveltermzzzz");
      assert.equal(await searchDialog.locator("[data-site-search-item]:visible").count(), 0, "Unmatched search shows no results");
      assert.equal(await searchDialog.locator("[data-site-search-alternatives]").isVisible(), true, "Unmatched search offers real public alternatives");
      await page.evaluate(() => sessionStorage.setItem("twe.site-search.recent", JSON.stringify(["Zanzibar", "x".repeat(80)])));
      await searchDialog.locator("[data-site-search-close]").click();
      await searchTrigger.click();
      assert.equal(await searchDialog.locator("[data-site-search-recent] button").filter({hasText:"Zanzibar"}).count(), 1,
        "Public search restores session-scoped recent searches");
      const recent = searchDialog.locator("[data-site-search-recent]");
      assert.ok(await recent.getByRole("button", { name: "Clear", exact: true }).evaluate(node => node.getBoundingClientRect().height >= 44), "Clear meets the mobile touch target");
      assert.ok(await recent.locator("h3").evaluate(node => getComputedStyle(node).fontFamily.includes("Quicksand")), "Recent searches use UI typography");
      assert.ok(await searchDialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Long recent search text does not overflow the dialog");
      await searchDialog.locator("[data-site-search-close]").click();
    }
    if (width <= 900) await menu.click();
    assert.equal(await page.locator(".closing-scene__image").evaluate(node=>getComputedStyle(node).objectPosition),
      width<=760?"50% 50%":"50% 60%");
    // Ticket fronts must maintain their gold duration and cream summary/title
    // even inside the lighter homepage editorial wrapper.
    const featuredCards = page.locator(".featured-journeys__card .twe-package-ticket");
    assert.equal(await featuredCards.count(), 2, "The ticket appearance check must run on both featured packages");
    const cardColors = await featuredCards.first().evaluate(el=>({
      duration:getComputedStyle(el.querySelector(".twe-ticket--front .twe-ticket__duration")).color,
      tagline:getComputedStyle(el.querySelector(".twe-ticket--front .twe-ticket__summary")).color,
      heading:getComputedStyle(el.querySelector(".twe-ticket--front h3 a")).color,
    }));
    assert.equal(cardColors.duration, "rgb(216, 181, 106)");
    assert.equal(cardColors.tagline, "rgb(244, 237, 227)");
    assert.equal(cardColors.heading, "rgb(244, 237, 227)");
    // Complete in-flight stepper transitions before measuring color contrast.
    await page.waitForFunction(() => {
      const root = document.querySelector(".journey-process__interactive");
      return !root || root.getAnimations({subtree:true}).every(animation => animation.playState !== "running");
    }, null, {timeout:5000});
    await page.addScriptTag({path:axe});
    const violations = await page.evaluate(async()=> (await window.axe.run(document,{
      runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa"]},
    })).violations.map(item=>({id:item.id,impact:item.impact,nodes:item.nodes.map(node=>node.target)})));
    assert.deepEqual(violations,[]);
    await page.screenshot({path:path.join(directory,"home-"+width+".png"),fullPage:true});
    await page.goto(origin+"/faqs",{waitUntil:"networkidle"});
    // A CMS-selected portrait logo must not stretch the solid header or
    // overlap the content below it. Use a same-origin fixture, not live media.
    const standardHeader = page.locator(".site-header");
    const standardLogo = standardHeader.locator(".brand__wordmark--gold");
    assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("cinematic-page")),false);
    await standardLogo.evaluate(el=>el.decode());
    const normalHeight = (await standardHeader.boundingBox()).height;
    const originalSrc = await standardLogo.getAttribute("src");
    const portraitPath = origin+"/test-portrait-header.svg";
    await page.route(portraitPath,route=>route.fulfill({
      contentType:"image/svg+xml",
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="1000"><rect width="200" height="1000" fill="#d8b56a"/></svg>',
    }));
    await standardLogo.evaluate(async(el,src)=>{el.src=src;await el.decode();},portraitPath);
    assert.ok((await standardLogo.boundingBox()).height <= (width <= 900 ? 56 : 64)+1,
      "Portrait CMS wordmark stays inside the non-hero logo height cap");
    assert.equal(await standardLogo.evaluate(el=>getComputedStyle(el).objectFit),"contain");
    assert.ok(Math.abs((await standardHeader.boundingBox()).height-normalHeight)<=1,
      "Changing logo aspect ratio does not increase the non-hero navbar height");
    await standardLogo.evaluate(async(el,src)=>{el.src=src;await el.decode();},originalSrc);
    await page.unroute(portraitPath);
    const disclosure=page.locator(".twe-accordion").first(),summary=disclosure.locator("summary");
    await summary.focus(); await page.keyboard.press("Enter");
    assert.equal(await disclosure.getAttribute("open"),"");
    await page.keyboard.press("Space");
    assert.equal(await disclosure.getAttribute("open"),null);
    await summary.tap({force:true}).catch(()=>summary.click());
    assert.equal(await disclosure.getAttribute("open"),"");
    await page.screenshot({path:path.join(directory,"faqs-"+width+".png"),fullPage:true});
    assert.deepEqual(errors,[]);
    await context.close();
  }
  // Keep the no-JavaScript regression deterministic: a native <summary>
  // responds to Enter/Space even when the long FAQ page or fixed header makes
  // an automated pointer click report "outside of the viewport".
  const noJs=await browser.newContext({
    javaScriptEnabled:false,
    viewport:{width:390,height:844},
    reducedMotion:"reduce",
  });
  const page=await noJs.newPage();
  await page.goto(origin+"/faqs",{waitUntil:"domcontentloaded"});
  const disclosure=page.locator(".twe-accordion").first();
  const summary=disclosure.locator("summary");
  await summary.focus();
  assert.equal(await summary.evaluate(el=>el===document.activeElement),true,
    "FAQ summary is keyboard-focusable without JavaScript");
  await page.keyboard.press("Enter");
  assert.equal(await disclosure.getAttribute("open"),"",
    "Native FAQ opens with Enter when scripting is disabled");
  await page.keyboard.press("Space");
  assert.equal(await disclosure.getAttribute("open"),null,
    "Native FAQ closes with Space when scripting is disabled");
  assert.ok(await page.locator("nav a").count()>0);
  await page.goto(origin, {waitUntil:"domcontentloaded"});
  const noScriptFlows = page.locator(".journey-process--option-a .journey-process__noscript-flow");
  assert.equal(await noScriptFlows.count(), 2,
    "Package and personal-planning flows both remain readable without JavaScript");
  for (const [index, label] of ["Packages", "Personal Planning"].entries()) {
    const flow = noScriptFlows.nth(index);
    assert.equal((await flow.locator("h3").first().innerText()).trim(), label);
    const expected = index === 0 ? 5 : 4;
    assert.equal(await flow.locator(".journey-process__fallback > li").count(), expected,
      `All ${expected} ${label} steps remain readable without JavaScript`);
  }
  await noJs.close();
  console.log(JSON.stringify({passed:true,widths:[320,375,390,768,1024,1440],accessibility:true,noJavaScript:true,screenshots:directory}));
} finally {
  await browser?.close();
  try {process.kill(-server.pid,"SIGTERM");} catch { /* Already stopped. */ }
}
