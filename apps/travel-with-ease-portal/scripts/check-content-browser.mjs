import { navigateWorkspace } from "./navigate-workspace.mjs";
import { readNotificationConfig, ResendSender } from "../../travel-with-ease-api/src/notifications/resend.js";
// Tests exercise the real API client; fixtures are not application code.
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
const widths = (process.env.TWE_TEST_WIDTHS || "320,390,600,768,1024,1440")
  .split(",")
  .map(value => Number.parseInt(value, 10))
  .filter(value => Number.isFinite(value) && value >= 320);
const output = await mkdtemp(path.join(tmpdir(), "twe-content-browser-"));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {}),
});
try {
  for (const width of widths) {
    console.log("Checking isolated CMS content at " + width + "px");
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      hasTouch: width < 768,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const requests = [];
    const writes = [];
    const navigate = name => navigateWorkspace(page, name);
    // Match the responsive CMS controls rather than clicking a hidden desktop outline.
    const jumpToSection = async label => {
      const outline = page.getByRole("navigation", { name: "Current page sections" });
      const picker = page.getByRole("button", { name: "Jump to section", exact: true });
      if (width <= 600) {
        await expect(outline).toBeHidden();
        await expect(picker).toBeVisible();
        await picker.click();
        await page.getByRole("option", { name: label, exact: true }).click();
      } else {
        await expect(picker).toBeHidden();
        await expect(outline).toBeVisible();
        await outline.getByRole("button", { name: label, exact: true }).click();
      }
    };
    await mockWorkspaceApi(page, {role: "owner", requests, writes, templateDelay: 100, contentDelay: 200});
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator(".session-toolbar").waitFor();
    if (width <= 900) {
      const nav = page.locator(".twe-bottom-nav");
      const navBox = await nav.boundingBox();
      assert.ok(Math.abs(navBox.x + navBox.width / 2 - width / 2) <= 1, "Floating navigation is centred");
      await expect(nav.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
      for (const button of await nav.getByRole("button").all()) {
        const box = await button.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, "Bottom navigation retains touch targets");
      }
    }
    const filteredRequest = page.waitForRequest(request => { const url = new URL(request.url()); return url.pathname === "/api/agent/inquiries" && url.searchParams.get("status") === "new"; });
    await page.getByRole("button", { name: "Open new enquiries", exact: true }).click();
    await filteredRequest;
    await expect(page.getByRole("button", { name: "Status", exact: true })).toContainText("New");
    await navigate(width <= 900 ? "Home" : "Overview");
    // A failing summary must not prevent unrelated CMS or recent-enquiry data from loading.
    await page.route("**/api/agent/inquiries/summary", route => route.fulfill({
      status: 503, json: { ok: false, error: { code: "service_unavailable", message: "Synthetic summary outage" } },
    }));
    await page.locator(".dashboard-toolbar").getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open new enquiries", exact: true })).toContainText("Unavailable");
    await expect(page.getByRole("button", { name: "Open website drafts", exact: true })).not.toContainText("Unavailable");
    await expect(page.getByRole("heading", { name: "Recent enquiries", exact: true })).toBeVisible();
    await page.unroute("**/api/agent/inquiries/summary");
    await page.getByRole("button", { name: "Open website drafts", exact: true }).click();
    await page.getByRole("heading", { name: "Pages with drafts", exact: true }).waitFor();
    await page
      .locator(".twe-draft-page-list li")
      .filter({ hasText: "About" })
      .getByRole("button", { name: "Resume editing About", exact: true })
      .click();
    await expect(page.getByRole("button", { name: "Section", exact: true })).toContainText("About");
    await navigate("Account");
    await page.getByRole("heading", { name: "Profile & settings", exact: true, level: 2 }).waitFor();
    await expect(page.locator(".account-summary")).toContainText("Demo Owner");
    assert.equal(await page.locator(".account-summary").evaluate(node => getComputedStyle(node).backgroundColor), "rgb(1, 12, 51)");
    const photoPicker = page.locator(".profile-photo-picker");
    await expect(photoPicker).toBeVisible();
    const photoInput = photoPicker.getByLabel("Choose photograph");
    await photoInput.focus();
    await expect(photoInput).toBeFocused();
    await expect(photoInput).toHaveCSS("outline-width", "2px");
    await page.getByRole("button", { name: "Account settings", exact: true }).click();
    await expect(page.getByText("owner@example.invalid", { exact: true })).toBeVisible();
    assert.equal(await page.getByText("synthetic-workspace", { exact: true }).count(), 0, "Internal workspace identifiers stay hidden");
    await page.getByRole("button", { name: "Sign-in and security", exact: true }).click();
    await expect(page.getByText(/^Current session expires:/)).toBeVisible();
    await page.locator(".account-workspace").getByRole("button", { name: "Sign out all devices", exact: true }).click();
    const signOutDialog = page.locator(".ui-erp-dialog-backdrop");
    await signOutDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await page.locator(".account-workspace").isVisible(), true, "Cancelling sign-out preserves the session");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `account-${width}.png`), fullPage: true });
    await navigate("Content");
    const desktopNavigation = page.getByRole("navigation", { name: "Staff navigation" });
    if (width > 900) {
      const contentPages = desktopNavigation.getByRole("group", { name: "Content sections" });
      for (const label of ["Packages", "Journal", "Travel Footprint"]) {
        await expect(contentPages.getByRole("button", { name: label, exact: true })).toBeVisible();
        await expect(desktopNavigation.getByRole("button", { name: label, exact: true })).toHaveCount(1);
      }
      await expect(desktopNavigation.getByRole("button", { name: "Travel Tips", exact: true })).toHaveCount(0);
    } else {
      for (const label of ["Packages", "Journal", "Travel Tips", "Travel Footprint"]) {
        await expect(page.getByRole("navigation", { name: "Workspace shortcuts" }).getByRole("button", { name: label, exact: true })).toHaveCount(0);
      }
    }
    const commands = page.locator(".twe-cms-command-bar");
    await expect(commands.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
    assert.equal(await commands.evaluate(node => getComputedStyle(node).position), "sticky");
    await jumpToSection("SEO");
    await expect(page.locator('[data-cms-section="seo"]')).toBeFocused();
    await expect(page.getByLabel("SEO title")).toBeVisible();
    const disclosure = page.locator(".twe-cms-workspace .twe-builder-disclosure").first();
    if (await disclosure.count()) {
      const disclosureSummary = disclosure.locator(":scope > summary");
      if (!(await disclosure.evaluate(node => node.open))) await disclosureSummary.click();
      await expect(disclosure).toHaveAttribute("open", "");
      await disclosureSummary.click();
      await expect(disclosure).not.toHaveAttribute("open", "");
      await disclosureSummary.click();
      await expect(disclosure).toHaveAttribute("open", "");
    }
    await jumpToSection("Hero");
    // The outline intentionally moves focus on the next animation frame.
    // Wait for that focus transfer before testing the field's own focus ring.
    await expect(page.locator('[data-cms-section="hero"]')).toBeFocused();
    const headingInput = page.getByLabel(/^Heading/);
    assert.equal(await headingInput.evaluate(element => getComputedStyle(element).borderTopWidth), "0px", "No nested input border");
    await expect(headingInput).toBeEnabled();
    await headingInput.focus();
    await expect(headingInput).toBeFocused();
    await expect(headingInput.locator("xpath=ancestor::*[contains(concat(' ',normalize-space(@class),' '),' ui-field__control ')][1]")).toHaveCSS("outline-width", "3px");
    const select = async (value) => {
      await page.getByRole("button", { name: "Section", exact: true }).click();
      const label = value.replaceAll("-", " ");
      await page.getByRole("option", { name: label[0].toUpperCase() + label.slice(1), exact: true }).click();
    };
    await page.getByRole("button", { name: "Section", exact: true }).click();
    assert.deepEqual(await page.getByRole("option").allTextContents(), [
      "Home",
      "Packages",
      "Services",
      "How it works",
      "Journal",
      "About",
      "Faqs",
      "Contact",
      "Travel footprint",
      "Privacy",
      "Terms",
      "Cookies",
      "Footer",
      "Navigation",
    ], "CMS pages follow the public website journey before supporting surfaces");
    await page.getByRole("option", { name: "Home", exact: true }).click();
    // Public Travel Tips redirects to Journal; the legacy records are not
    // exposed as a separate page in the normal editorial journey.
    await page.getByRole("button", { name: "Section", exact: true }).click();
    await expect(page.getByRole("option", { name: "Travel tips", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "Journal", exact: true }).click();
    const articleRecord = page.getByRole("region", {name:"Journal articles",exact:true}).locator(".twe-builder-disclosure").first();
    await articleRecord.waitFor();
    if (!(await articleRecord.evaluate(node => node.open))) await articleRecord.locator("summary").click();
    await page.getByLabel("Travel tip series").first().waitFor();
    await page.getByLabel("Website CTA button text (optional)").first().waitFor();
    await page.getByRole("group", { name: "Article card & listing", exact: true }).first().getByLabel(/^Article title/).fill("Changed demo article");
    const articleEditor = page.getByRole("group", { name: "Article detail page", exact: true }).first();
    const articleBody = articleEditor.getByRole("textbox", { name: /^Full article/ });
    await articleBody.fill("Pack your bag\nCheck your passport");
    await articleBody.evaluate(node => node.setSelectionRange(0, 4));
    await articleEditor.getByRole("button", { name: "Bold", exact: true }).click();
    await expect(articleBody).toHaveValue("**Pack** your bag\nCheck your passport");
    await articleBody.evaluate(node => node.setSelectionRange(0, node.value.length));
    await articleEditor.getByRole("button", { name: "Bulleted list", exact: true }).click();
    await expect(articleBody).toHaveValue("- **Pack** your bag\n- Check your passport");
    const richTextPreviewTrigger = articleEditor.getByRole("button", { name: "Preview", exact: true });
    await richTextPreviewTrigger.click();
    const richTextPreviewDialog = page.getByRole("dialog", { name: "Full article preview", exact: true });
    await expect(richTextPreviewDialog).toBeVisible();
    const formattedPreview = richTextPreviewDialog.locator(".twe-rich-preview");
    await expect(formattedPreview.locator("li strong")).toHaveText("Pack");
    await expect(formattedPreview.locator("li")).toHaveCount(2);
    await richTextPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(richTextPreviewDialog).toHaveCount(0);
    await expect(richTextPreviewTrigger).toBeFocused();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Formatting controls wrap without overflow");
    await page.getByLabel("Website CTA button text (optional)").first().fill("Plan my trip");
    const contentSave = page.getByRole("button", { name: "Save draft", exact: true });
    if (await contentSave.isEnabled()) await contentSave.click();
    else await page.getByText(/Saved · version/).waitFor();
    await page.getByRole("button", { name: "Preview saved content", exact: true }).click();
    const journalPreviewDialog = page.getByRole("dialog", { name: "Journal preview", exact: true });
    await journalPreviewDialog.getByRole("heading", { name: "Changed demo article", exact: true }).waitFor();
    await journalPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(journalPreviewDialog).toHaveCount(0);
    await select("travel-footprint");
    const countryField = page.getByLabel(/^Combined verified total/).first();
    await countryField.waitFor({state:"attached"});
    const countryRecord = countryField.locator("xpath=ancestor::details[1]");
    if (!(await countryRecord.evaluate(node => node.open))) await countryRecord.locator("summary").click();
    await page
      .getByLabel(/^Combined verified total/)
      .first()
      .fill("13");
    await page.screenshot({ path: path.join(output, "footprint-before-preview-" + width + ".png") });
    const invitationSave = page.getByRole("button", { name: "Save draft", exact: true });
    if (await invitationSave.isEnabled()) await invitationSave.click();
    else await page.getByText(/Saved · version/).waitFor();
    await page.getByRole("button", { name: "Preview saved content", exact: true }).click();
    const footprintPreviewDialog = page.getByRole("dialog", { name: "Travel footprint preview", exact: true });
    await footprintPreviewDialog.getByText("Kenya: 13 verified combined trips", { exact: true }).waitFor();
    await footprintPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(footprintPreviewDialog).toHaveCount(0);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: path.join(output, `footprint-${width}.png`),
      fullPage: true,
    });
    await select("contact");
    const contactDetails = page.locator('[data-cms-section="contact-details"]');
    await jumpToSection("Contact details");
    await expect(contactDetails).toBeFocused();
    const contactDisclosure = contactDetails.locator(":scope > details");
    if (!(await contactDisclosure.evaluate(node => node.open))) await contactDisclosure.locator(":scope > summary").click();
    await expect(contactDetails.getByLabel("Official email")).toBeEnabled();
    await expect(contactDetails.getByLabel("Official phone")).toBeEnabled();
    await select("privacy");
    // The section changes before its async draft is ready: the old draft must
    // be locked and must not be written to the new or previous section.
    const approvedCopy = page.getByRole("button", { name: "Load approved copy", exact: true });
    await expect(approvedCopy).toBeDisabled();
    await expect(page.getByLabel(/^Heading/)).toBeDisabled();
    await expect(page.getByLabel(/^Heading/)).toHaveValue("Demo privacy");
    await expect(approvedCopy).toBeEnabled();
    await approvedCopy.click();
    await expect(page.getByLabel(/^Heading/)).toHaveValue("Privacy notice");
    await page.waitForFunction(() => document.querySelector(".draft-save-status")?.textContent.includes("Saved · version 2"));
    assert.ok(requests.includes("/api/agent/content/privacy"), "Privacy draft fetched after section switch");
    assert.ok(
      writes.some(write => write.path === "/api/agent/content/privacy/draft" && write.heading === "Privacy notice"),
      "Approved Privacy content saves to the Privacy draft",
    );
    assert.equal(
      writes.some(write => write.path === "/api/agent/content/travel-footprint/draft" && write.heading === "Privacy notice"),
      false,
      "Approved Privacy content never writes to the Footprint draft",
    );
    assert.equal(
      await commands
        .getByRole("button", { name: "Publish saved changes", exact: true })
        .isEnabled(),
      true,
    );
    await page.screenshot({
      path: path.join(output, `policy-${width}.png`),
      fullPage: true,
    });
    await navigate("Media");
    await page
      .getByRole("button", { name: "Refresh Drive folder", exact: true })
      .click();
    const driveCard = page.getByRole("button", { name: /^Demo photo — no Drive connection/ });
    await driveCard.click();
    await expect(driveCard).toHaveAttribute("aria-pressed", "true");
    const driveForm = page.getByRole("group", {
      name: "Import from the approved folder",
      exact: true,
    });
    await driveForm
      .getByLabel(/^Alternative text/)
      .fill("Drive interface fixture");
    await driveForm
      .getByRole("button", { name: "Import 1 selected image", exact: true })
      .click();
    await page
      .getByText(
        "1 of 1 selected image imported or already available. The live website has not changed.",
        { exact: true },
      )
      .waitFor();
    const notifications = page.getByRole("button", {
      name: "Dismiss notification",
      exact: true,
    });
    // Toasts also expire automatically; a dismissal racing that expiry is
    // successful cleanup, not a failed user action. Keep genuine failures fatal.
    const dismissNotifications = async () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        const before = await notifications.count();
        if (!before) break;
        try {
          await notifications.first().click({ timeout: 2000 });
        } catch (error) {
          if (error.name !== "TimeoutError" || await notifications.count() >= before) throw error;
        }
        // The exit animation retains a disabled dismiss button until removal.
        // Wait for actual removal before targeting another notification.
        await expect.poll(() => notifications.count(), { timeout: 2500 }).toBeLessThan(before);
      }
      await expect(notifications).toHaveCount(0);
    };
    await dismissNotifications();
    await page.screenshot({
      path: path.join(output, `drive-media-${width}.png`),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await navigate("Content");
    // Reselecting the already-active home section must not leave its controls
    // disabled indefinitely (no page-change effect would run in that case).
    await page.getByLabel(/^Heading/).waitFor();
    await select("home");
    await expect(page.getByLabel(/^Heading/)).toBeEnabled();
    const hero = page.locator('[data-cms-section="hero"]');
    const heroDisclosure = hero.locator(":scope > details");
    if (!(await heroDisclosure.evaluate(node => node.open))) await heroDisclosure.locator(":scope > summary").click();
    const openPicker = hero.getByRole("button", { name: "Choose desktop image", exact: true });
    await openPicker.click();
    const picker = page.getByRole("dialog", { name: "Desktop image library" });
    await picker.waitFor();
    await expect(picker.getByRole("button", { name: "Refresh Drive folder", exact: true })).toHaveCount(0);
    await picker.getByRole("button", { name: "Select Drive interface fixture", exact: true }).click();
    await picker.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(picker).toBeHidden();
    await expect(openPicker).toBeFocused();
    await openPicker.click();
    await picker.getByRole("button", { name: "Select Drive interface fixture", exact: true }).click();
    await picker.getByRole("button", { name: "Use selected image", exact: true }).click();
    await expect(picker).toBeHidden();
    // Selection is confirmed by the real section image preview and replace action.
    await expect(hero.getByRole("img", { name: "Selected draft image", exact: true })).toBeVisible();
    await expect(hero.getByRole("button", { name: "Replace desktop image", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    assert.ok(requests.length > 0, "Actual API client exercised against isolated HTTP fixtures");
    await navigate("Templates");
    await expect(page.getByRole("button", { name: "Browse templates", exact: true })).toHaveCount(0);
    const groupPicker = page.getByRole("button", { name: "Group", exact: true });
    const emailPicker = page.getByRole("button", { name: "Email", exact: true });
    await expect(groupPicker).toContainText("Enquiries");
    await expect(emailPicker).toContainText("Enquiry acknowledgement");
    await page.getByLabel("Subject").waitFor();
    await page.getByLabel(/^Heading/).fill("Synthetic acknowledgement");
    assert.equal(await page.getByRole("button", { name: "Activate saved template", exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "Preview email", exact: true }).click();
    const acknowledgementPreviewDialog = page.getByRole("dialog", { name: "Enquiry acknowledgement email preview", exact: true });
    await page.frameLocator('iframe[title="Enquiry acknowledgement preview"]')
      .getByRole("heading", { name: "Synthetic acknowledgement", exact: true }).waitFor();
    await acknowledgementPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(acknowledgementPreviewDialog).toHaveCount(0);
    const templateSave = page.getByRole("button", { name: "Save draft", exact: true });
    if (await templateSave.isEnabled()) await templateSave.click({ timeout: 1000 }).catch(() => {});
    await page.getByText(/^Draft revision 1 ·/).waitFor();
    await page.getByRole("button", { name: "Activate saved template", exact: true }).click();
    await page.locator(".ui-erp-dialog-backdrop")
      .getByRole("button", { name: "Activate template", exact: true }).click();
    await page.getByText("Draft revision 2 · Active revision 1", { exact: true }).waitFor();
    await groupPicker.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: "Administration", exact: true }).click();
    await expect(emailPicker).toContainText("Staff invitation");
    await page.getByText("Draft revision 0 · Default invitation copy", { exact: true }).waitFor();
    await expect(page.getByLabel(/^Heading/)).toBeEnabled();
    await page.getByLabel(/^Heading/).fill("Synthetic team invitation");
    await emailPicker.click();
    await page.getByRole("option", { name: "Staff invitation", exact: true }).click();
    await expect(page.getByLabel(/^Heading/)).toHaveValue("Synthetic team invitation");
    await groupPicker.click();
    await page.getByRole("option", { name: "Enquiries", exact: true }).click();
    await page.locator(".ui-erp-dialog-backdrop")
      .getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await page.getByLabel(/^Heading/).inputValue(), "Synthetic team invitation", "Cancelling a type change retains unsaved copy");
    await page.getByRole("button", { name: "Preview email", exact: true }).click();
    const invitationPreview = page.frameLocator('iframe[title="Staff invitation preview"]');
    await invitationPreview.getByRole("heading", { name: "Synthetic team invitation", exact: true }).waitFor();
    assert.match(await invitationPreview.locator("body").innerText(), /does not grant workspace access/);
    const invitationPreviewDialog = page.getByRole("dialog", { name: "Staff invitation email preview", exact: true });
    await invitationPreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(invitationPreviewDialog).toHaveCount(0);
    const invitationTemplateSave = page.getByRole("button", { name: "Save draft", exact: true });
    if (await invitationTemplateSave.isEnabled()) await invitationTemplateSave.click({ timeout: 1000 }).catch(() => {});
    await page.getByText(/^Draft revision 1 ·/).waitFor();
    const approveSavedTemplate = page.getByRole("button", { name: "Approve saved template", exact: true });
    await expect(approveSavedTemplate).toBeEnabled();
    await approveSavedTemplate.click();
    const approveTemplate = page.locator(".ui-erp-dialog-backdrop")
      .getByRole("button", { name: "Approve template", exact: true });
    await approveTemplate.waitFor({ state: "visible", timeout: 2000 }).catch(async () => {
      await approveSavedTemplate.click();
      await approveTemplate.waitFor({ state: "visible" });
    });
    await approveTemplate.click();
    await page.getByText("Draft revision 2 · Approved revision 1", { exact: true }).waitFor();
    await dismissNotifications();
    await page.screenshot({ path: path.join(output, `invitation-template-${width}.png`), fullPage: true });
    await groupPicker.click();
    await page.getByRole("option", { name: "Enquiries", exact: true }).click();
    await expect(emailPicker).toContainText("Enquiry acknowledgement");
    await page.getByText("Draft revision 2 · Active revision 1", { exact: true }).waitFor();
    await expect(page.getByLabel(/^Heading/)).toHaveValue("Synthetic acknowledgement");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await dismissNotifications();
    await page.screenshot({ path: path.join(output, `templates-${width}.png`), fullPage: true });
    // Every package uses the one shared Package enquiry template.
    await emailPicker.click();
    await expect(page.getByRole("option", { name: /Sample journey/ })).toHaveCount(0);
    await page.getByRole("option", { name: "Package enquiry", exact: true }).click();
    await page.getByText("Draft revision 0 · Default template active", { exact: true }).waitFor();
    await expect(page.getByLabel(/^Heading/)).toBeEnabled();
    await page.getByLabel(/^Heading/).fill("Your package enquiry");
    await page.getByRole("button", { name: "Preview email", exact: true }).click();
    const packagePreview = page.frameLocator('iframe[title="Package enquiry preview"]');
    await packagePreview.getByRole("heading", { name: "Your package enquiry", exact: true }).waitFor();
    assert.match(await packagePreview.locator("body").innerText(), /Sample package/);
    await page.getByRole("button", { name: "Mobile", exact: true }).click();
    await expect(page.locator('iframe[title="Package enquiry preview"]')).toHaveClass("template-preview-mobile");
    await expect(page.getByRole("button", { name: "Mobile", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Desktop", exact: true })).toHaveAttribute("aria-pressed", "false");
    const packagePreviewDialog = page.getByRole("dialog", { name: "Package enquiry email preview", exact: true });
    await packagePreviewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(packagePreviewDialog).toHaveCount(0);
    const packageTemplateSave = page.getByRole("button", { name: "Save draft", exact: true });
    if (await packageTemplateSave.isEnabled()) await packageTemplateSave.click({ timeout: 1000 }).catch(() => {});
    await page.getByText(/^Draft revision 1 ·/).waitFor();
    await page.getByRole("button", { name: "Activate saved template", exact: true }).click();
    await page.locator(".ui-erp-dialog-backdrop").getByRole("button", { name: "Activate template", exact: true }).click();
    await page.getByText("Draft revision 2 · Active revision 1", { exact: true }).waitFor();
    await emailPicker.click();
    await page.getByRole("option", { name: "Enquiry acknowledgement", exact: true }).click();
    await expect(page.getByLabel(/^Heading/)).toHaveValue("Synthetic acknowledgement");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.ok(requests.length > 0, "Actual API client exercised against isolated HTTP fixtures");
    await context.close();
  }
  // Render actual generated delivery HTML independently of the CMS preview.
  // No provider request, external navigation or real email is permitted.
  const sender = new ResendSender(readNotificationConfig({ APP_ENV:"staging", TWE_RESEND_API_KEY:"synthetic-only", TWE_EMAIL_FROM:"Travel With Ease <sender@example.invalid>", TWE_PORTAL_ORIGIN:"https://portal-staging.example.invalid" }), async () => { throw new Error("Email delivery is forbidden in browser QA"); });
  const payload = sender.payload({ id:"57f9be65-c7aa-4bf8-97ce-e60fdb8e3c33", contact:{ name:"Synthetic Traveller", email:"traveller@example.invalid" } });
  for (const width of [320,390,768]) {
    const context = await browser.newContext({ viewport:{width,height:900}, reducedMotion:"reduce", isMobile:width<600, hasTouch:width<600 });
    await context.route("**/*", route => route.abort());
    const emailPage = await context.newPage();
    for (const [kind, html] of [["customer",payload.html],["staff",payload.staff.html]]) {
      await emailPage.setContent(html);
      assert.equal(await emailPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${kind} email fits ${width}px`);
      assert.equal(await emailPage.evaluate(() => innerWidth), width, `${kind} email uses intended viewport`);
      await expect(emailPage.getByRole("img", {name:"Travel With Ease",exact:true})).toHaveAttribute("src", /Primary%20gold\.png$/);
      if (kind === "staff") await expect(emailPage.getByRole("link", {name:"View enquiry",exact:true})).toBeVisible();
      await emailPage.screenshot({path:path.join(output, `delivery-${kind}-${width}.png`),fullPage:true});
    }
    await context.close();
  }
  console.log(
    JSON.stringify({
      passed: true,
      widths,
      screenshots: output,
      scope: "Real portal components and API transport using isolated Playwright HTTP fixtures",
    }),
  );
} finally {
  await browser.close();
}
