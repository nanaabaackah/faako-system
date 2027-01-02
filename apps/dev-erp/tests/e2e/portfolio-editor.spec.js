import { Buffer } from "node:buffer";
import { expect, test } from "@playwright/test";
import { minimal } from "../../backend/portfolio/portfolioTestContent.js";

const user = { id: 1, organizationId: 7, organization: { id: 7, name: "By Nana" }, fullName: "Ama Owusu", role: { name: "Admin", permissions: { modules: [] } }, disabledModules: [] };
const summary = { caseStudies: 1, articles: 1, homeProjects: 1, experience: 1, services: 1, pagesWithSeo: 8 };

async function mockApi(page, { imported = true, conflict = false, resume = null, images = [], privacy = { blocking: [], warnings: [] }, publishing = { portfolioOrganization: true, live: true, preview: true, previewUrl: "https://portfolio-preview.example.pages.dev" } } = {}) {
  const state = { draft: imported ? minimal() : null, revision: imported ? 1 : 0, saves: [], imports: [], restores: [], resume, uploads: [], images: structuredClone(images), imageUploads: [], imageDeletes: [], publishing, publications: [], publishes: [], privacy };
  await page.addInitScript((stored) => localStorage.setItem("faako_user", JSON.stringify(stored)), user);
  // Thumbnails come from the portfolio site; a 1x1 PNG stands in for each.
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  await page.route("https://site.example/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: pixel }));
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user, csrfToken: "csrf-token" });
    if (pathname === "/api/portfolio") return reply(state.draft ? { content: state.draft, revision: state.revision, updatedAt: "2027-01-04T09:00:00Z", summary } : { content: null, revision: 0 });
    if (pathname === "/api/portfolio/privacy-check") return reply(state.privacy);
    if (pathname === "/api/portfolio/publications") return reply({ publishing: state.publishing, publications: [...state.publications].reverse() });
    if (pathname === "/api/portfolio/publish") {
      const body = route.request().postDataJSON();
      state.publishes.push(body);
      const publication = { id: state.publications.length + 1, target: body.target.toUpperCase(), revision: body.baseRevision, hookStatus: "SENT", hookError: null, restoredFromId: null, publishedBy: "Ama Owusu", createdAt: "2027-01-02T10:00:00Z", hasResumePdf: true };
      state.publications.push(publication);
      return reply({ id: publication.id, target: publication.target, revision: publication.revision, hookStatus: "SENT", hookError: null });
    }
    const again = pathname.match(/^\/api\/portfolio\/publications\/(\d+)\/republish$/);
    if (again) {
      const source = state.publications.find((item) => item.id === Number(again[1]));
      const publication = { ...source, id: state.publications.length + 1, target: "LIVE", restoredFromId: source.id };
      state.publications.push(publication);
      state.publishes.push({ republish: source.id });
      return reply({ id: publication.id, target: "LIVE", revision: publication.revision, hookStatus: "SENT", hookError: null });
    }
    if (pathname === "/api/portfolio/documents/resume/file") return route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.7\n%%EOF\n" });
    if (pathname === "/api/portfolio/documents/resume" && method === "PUT") {
      state.uploads.push({ type: route.request().headers()["content-type"], name: route.request().headers()["x-file-name"], size: route.request().postDataBuffer()?.length });
      state.resume = { fileName: route.request().headers()["x-file-name"], size: route.request().postDataBuffer()?.length, uploadedAt: "2027-01-02T10:00:00Z", uploadedBy: "Ama Owusu", outdated: false };
      return reply({ document: state.resume });
    }
    if (pathname === "/api/portfolio/documents/resume") return reply({ document: state.resume });
    if (pathname === "/api/portfolio/images" && method === "POST") {
      const headers = route.request().headers();
      state.imageUploads.push({ type: headers["content-type"], name: headers["x-file-name"], size: route.request().postDataBuffer()?.length });
      const id = state.images.length + 10;
      const image = { id, path: `/imgs/uploads/${headers["x-file-name"].toLowerCase().replace(/\.[a-z]+$/, "").replace(/[^a-z0-9]+/g, "-")}-0123456789.webp`, fileName: headers["x-file-name"], width: 1200, height: 800, size: 120_000, checksum: "c".repeat(64), uploadedAt: "2027-01-02T10:00:00Z", uploadedBy: "Ama Owusu", uses: 0, published: false };
      state.images.unshift(image);
      return reply({ image, created: true }, 201);
    }
    if (pathname === "/api/portfolio/images") return reply({ images: state.images, storage: { used: state.images.reduce((sum, image) => sum + image.size, 0), limit: 200 * 1024 * 1024 } });
    if (/^\/api\/portfolio\/images\/\d+\/file$/.test(pathname)) return route.fulfill({ status: 200, contentType: "image/png", body: pixel });
    const imageId = pathname.match(/^\/api\/portfolio\/images\/(\d+)$/);
    if (imageId && method === "DELETE") { state.imageDeletes.push(Number(imageId[1])); state.images = state.images.filter((image) => image.id !== Number(imageId[1])); return reply({ deleted: true }); }
    if (pathname === "/api/portfolio/media") return reply({ siteUrl: "https://site.example", images: ["/imgs/me.jpg", "/imgs/odoo.png", "/imgs/team.png"] });
    if (pathname === "/api/portfolio/import") {
      const { apply } = route.request().postDataJSON();
      state.imports.push(apply);
      if (apply) { state.draft = minimal(); state.revision = 1; }
      return reply({ applied: Boolean(apply), action: "create", revision: apply ? 1 : 0, summary });
    }
    if (pathname === "/api/portfolio/draft" && method === "PUT") {
      const body = route.request().postDataJSON();
      state.saves.push(body);
      if (conflict) return reply({ error: "The draft was saved from somewhere else.", revision: 5 }, 409);
      state.draft = body.content;
      state.revision += 1;
      return reply({ saved: true, revision: state.revision });
    }
    if (pathname === "/api/portfolio/revisions") {
      return reply({ revisions: [
        { revision: state.revision, source: state.revision === 1 ? "IMPORT" : "EDIT", savedBy: "Ama Owusu", createdAt: "2027-01-04T09:00:00Z", updatedAt: "2027-01-04T09:00:00Z" },
        ...(state.revision > 1 ? [{ revision: 1, source: "IMPORT", savedBy: "Ama Owusu", createdAt: "2027-01-03T09:00:00Z", updatedAt: "2027-01-03T09:00:00Z" }] : []),
      ] });
    }
    const restore = pathname.match(/^\/api\/portfolio\/revisions\/(\d+)\/restore$/);
    if (restore) { state.restores.push({ revision: Number(restore[1]), ...route.request().postDataJSON() }); state.revision += 1; return reply({ saved: true, revision: state.revision }); }
    return reply({ notifications: [], unreadCount: 0, invoices: [], links: [], payments: [], reports: [], items: [] });
  });
  return state;
}

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the menu has a Content group with Portfolio and its two pages", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  const menu = page.getByRole("navigation", { name: "Main module navigation" });
  await expect(menu.getByRole("group", { name: "Content" }).getByRole("link", { name: "Portfolio" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Portfolio sections" }).getByRole("link")).toHaveText(["Overview", "Profile", "Experience & Skills", "Projects & Case Studies", "Articles", "Media & Documents"]);
});

test("with no draft, Overview checks the site first and imports only when asked", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await mockApi(page, { imported: false });
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Check the site content" }).click();
  await expect(page.getByText("Pages with search listings")).toBeVisible();
  expect(state.imports).toEqual([false]);
  await page.screenshot({ path: testInfo.outputPath("overview-import-390.png"), fullPage: true });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Version 1, last saved", { exact: false })).toBeVisible();
  expect(state.imports).toEqual([false, true]);
  await expect(page.getByText("Current draft")).toBeVisible();
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
});

test("publishing asks first, sends the version on screen, and can put an earlier publication back", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Nothing published from Dev ERP yet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the preview" })).toHaveAttribute("href", "https://portfolio-preview.example.pages.dev");
  await page.getByRole("button", { name: "Publish to the live site" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Publish to the live site?" });
  await expect(dialog).toContainText("Version 1 of the draft");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect.poll(() => state.publishes).toEqual([{ target: "live", baseRevision: 1, acknowledgePrivacy: false }]);
  await expect(page.getByText("Live site: version 1")).toBeVisible();
  await expect(page.getByText("On the live site", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Build a preview?" }).getByRole("button", { name: "Build preview" }).click();
  await expect(page.getByText("Preview: version 1")).toBeVisible();
  // The current live publication is tagged, so only the preview can be put on the live site.
  await expect(page.getByRole("button", { name: "Put this on the live site" })).toHaveCount(1);
  await page.getByRole("button", { name: "Put this on the live site" }).click();
  await page.getByRole("alertdialog", { name: "Put publication 2 back on the live site?" }).getByRole("button", { name: "Put it back" }).click();
  await expect(page.getByText("Live site: version 1, put back from publication 2")).toBeVisible();
  await expect(page.getByText("On the live site", { exact: true })).toHaveCount(1);
  expect(state.publishes.at(-1)).toEqual({ republish: 2 });
  await page.screenshot({ path: testInfo.outputPath("publishing-1440.png"), fullPage: true });
});

test("new privacy warnings are listed before publishing, and publishing needs a second look", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page, { privacy: { blocking: [], warnings: [{ path: "caseStudies.0.summary", kind: "a price", excerpt: "GHS 12,000" }] } });
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Publish to the live site" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Publish to the live site?" });
  await expect(dialog).toContainText("Check these before they become public:");
  await expect(dialog).toContainText("Case studies: a price, “GHS 12,000”");
  await page.screenshot({ path: testInfo.outputPath("privacy-dialog-1440.png") });
  await dialog.getByRole("button", { name: "Publish anyway" }).click();
  await expect.poll(() => state.publishes).toEqual([{ target: "live", baseRevision: 1, acknowledgePrivacy: true }]);
});

test("something that looks like a secret stops publishing before anything is sent", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page, { privacy: { blocking: [{ path: "caseStudies.0.summary", kind: "a payment provider secret key", excerpt: "sk_l…dc" }], warnings: [] } });
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Publish to the live site" }).click();
  await expect(page.getByText("Not published. Remove a payment provider secret key (Case studies: sk_l…dc) first.")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(state.publishes).toEqual([]);
});

test("publishing explains itself when it is not set up or belongs to another organisation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { publishing: { portfolioOrganization: true, live: false, preview: false, previewUrl: null } });
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Publishing is not set up yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish to the live site" })).toHaveCount(0);
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
});

test("an Admin of another organisation cannot publish the portfolio", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, { publishing: { portfolioOrganization: false, live: true, preview: true, previewUrl: null } });
  await page.goto("/portfolio", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Not the portfolio's organisation")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish to the live site" })).toHaveCount(0);
});

test("Profile saves edits automatically from the version it started from", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByLabel("Greeting").fill("Hello, I'm Nana");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].baseRevision).toBe(1);
  expect(state.saves[0].content.home.heroTitle).toBe("Hello, I'm Nana");
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByLabel("Role").fill("Product Engineer");
  await expect.poll(() => state.saves.length).toBe(2);
  expect(state.saves[1].baseRevision).toBe(2);
});

test("a problem shows beside its field and nothing is saved until it is fixed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Greeting").fill("");
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();
  await expect(page.getByText(/Fix the problem shown below/)).toBeVisible();
  await page.waitForTimeout(1800);
  expect(state.saves).toEqual([]);
  await page.getByLabel("Greeting").fill("Hi again");
  await expect.poll(() => state.saves.length).toBe(1);
});

test("a save from an out-of-date tab is refused and offers a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, { conflict: true });
  await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Greeting").fill("Changed here");
  await expect(page.getByText("Saved from somewhere else")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
});

test("Experience & Skills edits timeline roles, nested highlights and lists, and saves them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/experience", { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "Company", exact: true }).first().fill("Faako");
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].content.home.experience[0].company).toBe("Faako");
  await page.getByRole("textbox", { name: "Highlight 1", exact: true }).fill("Shipped the portfolio editor.");
  await expect.poll(() => state.saves.length).toBe(2);
  expect(state.saves[1].content.resume.experience[0].highlights).toEqual(["Shipped the portfolio editor."]);
  await page.getByRole("button", { name: "Add certificate" }).click();
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();
  await expect(page.getByText("Fill this in.")).toBeVisible();
  await page.getByRole("textbox", { name: /^Certificate 2/ }).fill("Prisma Essentials");
  await expect.poll(() => state.saves.length).toBe(3);
  expect(state.saves[2].content.about.certificates).toEqual(["React", "Prisma Essentials"]);
});

test("Projects & Case Studies edits cards and a case study, and keeps its address fixed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/projects", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Address: /projects/odoo")).toBeVisible();
  await page.getByRole("textbox", { name: /^Badge/ }).fill("Featured");
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].content.projectsPage.projects[0].badge).toBe("Featured");
  await page.getByRole("textbox", { name: /^Point 1/ }).fill("A clearer problem statement.");
  await expect.poll(() => state.saves.length).toBe(2);
  expect(state.saves[1].content.caseStudies[0].sections[0].list).toEqual(["A clearer problem statement."]);
  await page.getByRole("checkbox", { name: "Opens another site" }).last().check();
  await expect.poll(() => state.saves.length).toBe(3);
  expect(state.saves[2].content.caseStudies[0].actions[0].external).toBe(true);
  await page.getByRole("checkbox", { name: "Opens another site" }).last().uncheck();
  await expect.poll(() => state.saves.length).toBe(4);
  expect("external" in state.saves[3].content.caseStudies[0].actions[0]).toBe(false);
  await page.getByRole("textbox", { name: /^Address/ }).first().fill("/projects/missing");
  await expect(page.getByText("/projects/missing is not a page on the site.")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(state.saves.length).toBe(4);
});

test("Articles edits the blog page, a card's button and an article page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/articles", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Address: /blog/odoo-notes")).toBeVisible();
  await page.getByRole("textbox", { name: /^Button text/ }).fill("Read the notes");
  await expect.poll(() => state.saves.length, { timeout: 30_000 }).toBe(1);
  expect(state.saves[0].content.articles.cards[0].cta).toEqual({ label: "Read the notes", href: "/blog/odoo-notes" });
  await page.getByRole("textbox", { name: /^Button address/ }).fill("/blog/gone");
  await expect(page.getByText("/blog/gone is not a page on the site.")).toBeVisible();
  await page.getByRole("textbox", { name: /^Button address/ }).fill("/blog/odoo-notes");
  await page.getByRole("textbox", { name: /^Point 1/ }).fill("Start with the workflow.");
  // The address fix may save on its own first on a slow machine; wait for the save with the point.
  await expect.poll(() => state.saves.at(-1)?.content.articlePages[0].sections[0].list, { timeout: 30_000 }).toEqual(["Start with the workflow."]);
  expect(state.saves.at(-1).content.articles.cards[0].cta.href).toBe("/blog/odoo-notes");
});

test("an image is chosen from the site's images, not typed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("/imgs/me.jpg")).toBeVisible();
  await page.getByRole("button", { name: "Choose portrait image" }).click();
  const picker = page.getByRole("dialog", { name: "Choose an image" });
  await picker.getByRole("searchbox", { name: "Search images by name" }).fill("odoo");
  await expect(picker.getByRole("list", { name: "Site images" }).getByRole("button")).toContainText(["odoo.png"]);
  await picker.getByRole("button", { name: /odoo\.png/ }).click();
  await expect(picker).toHaveCount(0);
  await expect.poll(() => state.saves.length, { timeout: 30_000 }).toBe(1);
  expect(state.saves[0].content.home.portraitImage).toBe("/imgs/odoo.png");
});

test("an image uploaded from the picker is chosen and saved by its upload address", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Choose portrait image" }).click();
  const picker = page.getByRole("dialog", { name: "Choose an image" });
  await expect(picker.getByText("Location and camera details are removed.", { exact: false })).toBeVisible();
  await picker.getByLabel("Upload an image").setInputFiles({ name: "animation.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(picker.getByText("animation.gif: upload a JPEG, PNG or WebP image.")).toBeVisible();
  expect(state.imageUploads).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("picker-upload-1440.png") });
  const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  await picker.getByLabel("Upload an image").setInputFiles({ name: "Team photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(picker).toHaveCount(0);
  expect(state.imageUploads).toEqual([{ type: "image/jpeg", name: "Team photo.jpg", size: photo.length }]);
  await expect.poll(() => state.saves.length, { timeout: 30_000 }).toBe(1);
  expect(state.saves[0].content.home.portraitImage).toBe("/imgs/uploads/team-photo-0123456789.webp");
  await expect(page.getByText("Team photo.jpg", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Choose portrait image" }).click();
  await expect(picker.getByRole("list", { name: "Uploaded images" }).getByRole("button", { name: /Team photo\.jpg/ })).toHaveAttribute("aria-pressed", "true");
});

test("Media & Documents uploads images, says why one is kept, and deletes an unused one after asking", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const draft = minimal();
  const inUse = { id: 1, path: draft.home.portraitImage = "/imgs/uploads/portrait-aaaaaaaaaa.webp", fileName: "Portrait.jpg", width: 800, height: 1000, size: 90_000, checksum: "a".repeat(64), uploadedAt: "2027-01-02T10:00:00Z", uploadedBy: "Ama Owusu", uses: 1, published: true };
  const published = { ...inUse, id: 2, path: "/imgs/uploads/old-bbbbbbbbbb.webp", fileName: "Old banner.png", uses: 0, published: true };
  const unused = { ...inUse, id: 3, path: "/imgs/uploads/spare-cccccccccc.webp", fileName: "Spare.webp", uses: 0, published: false };
  const state = await mockApi(page, { images: [inUse, published, unused] });
  state.draft = draft;
  await page.goto("/portfolio/media", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Uploaded images (3)" })).toBeVisible();
  await expect(page.getByText("264 KB of 200.0 MB used.", { exact: false })).toBeVisible();
  const uploaded = page.getByRole("list", { name: "Uploaded images" });
  await expect(uploaded.getByRole("listitem").filter({ hasText: "Portrait.jpg" })).toContainText("In use, so it can't be deleted.");
  await expect(uploaded.getByRole("listitem").filter({ hasText: "Old banner.png" })).toContainText("Kept for putting an earlier publication back.");
  await expect(uploaded.getByRole("button", { name: "Delete Portrait.jpg" })).toHaveCount(0);
  await expect(uploaded.getByRole("listitem").filter({ hasText: "Spare.webp" })).toContainText("800 × 1000");
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("media-uploads-390.png"), fullPage: true });

  await page.getByLabel("Upload images").setInputFiles([
    { name: "One.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    { name: "Two.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff]) },
    { name: "Three.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") },
  ]);
  await expect(page.getByRole("heading", { name: "Uploaded images (5)" })).toBeVisible();
  await expect(page.getByText("Three.gif: upload a JPEG, PNG or WebP image.")).toBeVisible();
  expect(state.imageUploads.map((item) => item.name)).toEqual(["One.png", "Two.jpg"]);

  await uploaded.getByRole("button", { name: "Delete Spare.webp" }).click();
  const confirmDialog = page.getByRole("alertdialog", { name: "Delete this image?" });
  await confirmDialog.getByRole("button", { name: "Keep image" }).click();
  expect(state.imageDeletes).toEqual([]);
  await uploaded.getByRole("button", { name: "Delete Spare.webp" }).click();
  await confirmDialog.getByRole("button", { name: "Delete image" }).click();
  await expect(uploaded.getByRole("listitem").filter({ hasText: "Spare.webp" })).toHaveCount(0);
  expect(state.imageDeletes).toEqual([3]);
});

test("Media & Documents lists the site's images and how often the draft uses each", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/portfolio/media", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Site images (3)" })).toBeVisible();
  const odoo = page.getByRole("listitem").filter({ hasText: "odoo.png" });
  await expect(odoo).toContainText(/Used \d+ times/);
  await expect(page.getByRole("listitem").filter({ hasText: "team.png" })).toContainText("Not used");
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("media-390.png"), fullPage: true });
});

test("the résumé PDF is uploaded, checked in the browser first, and can be downloaded", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await mockApi(page);
  await page.goto("/portfolio/media", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("No PDF uploaded yet.", { exact: false })).toBeVisible();
  await page.getByLabel("Upload a PDF").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("Choose a PDF file.")).toBeVisible();
  expect(state.uploads).toEqual([]);
  const pdfFile = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n");
  await page.getByLabel("Upload a PDF").setInputFiles({ name: "Nana Resume.pdf", mimeType: "application/pdf", buffer: pdfFile });
  await expect(page.getByText("Nana Resume.pdf, 1 KB.", { exact: false })).toBeVisible();
  expect(state.uploads).toEqual([{ type: "application/pdf", name: "Nana Resume.pdf", size: pdfFile.length }]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("Nana Resume.pdf");
});

test("the Media page warns when the résumé text changed after the PDF was uploaded", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { resume: { fileName: "resume.pdf", size: 204800, uploadedAt: "2027-01-02T10:00:00Z", uploadedBy: "Ama Owusu", outdated: true } });
  await page.goto("/portfolio/media", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("The résumé text has changed")).toBeVisible();
  await expect(page.getByText("resume.pdf, 200 KB.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Replace the PDF")).toBeVisible();
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await page.getByText("Résumé PDF").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("resume-390.png") });
});

for (const width of [390, 1440]) {
  test(`Articles fits at ${width}px without sideways scrolling`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/portfolio/articles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Articles", exact: true })).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`articles-${width}.png`), fullPage: true });
  });
}

for (const width of [390, 1440]) {
  test(`Projects & Case Studies fits at ${width}px without sideways scrolling`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/portfolio/projects", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Projects & Case Studies" })).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`projects-${width}.png`), fullPage: true });
  });
}

for (const width of [390, 1440]) {
  test(`Experience & Skills fits at ${width}px without sideways scrolling`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/portfolio/experience", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Experience & Skills" })).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`experience-${width}.png`), fullPage: true });
  });
}

for (const width of [390, 1440]) {
  test(`Profile fits at ${width}px without sideways scrolling`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/portfolio/profile", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Greeting")).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`profile-${width}.png`), fullPage: true });
  });
}
