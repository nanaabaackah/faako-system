import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { navigateWorkspace } from "./navigate-workspace.mjs";

const require = createRequire(new URL("../../stroane-web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const origin = `http://127.0.0.1:${process.env.TWE_PORTAL_PORT || 5188}`;
const output = await mkdtemp(path.join(tmpdir(), "twe-travel-document-layouts-"));
const widths = (process.env.TWE_DOCUMENT_WIDTHS || "320,375,390,430,768,1440")
  .split(",").map(Number);
const kinds = (process.env.TWE_DOCUMENT_KINDS || "proposal,pack").split(",");
const layouts = ["classic", "editorial", "immersive"];

assert.equal(new URL(origin).hostname, "127.0.0.1");
assert.equal((await fetch(origin)).ok, true, "Start the isolated TWE workspace first.");

const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
    : {}),
});

async function reset() {
  const response = await fetch(origin + "/__workspace", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-TWE-Workspace": "local-preview" },
    body: JSON.stringify({ action: "role", role: "owner" }),
  });
  assert.equal(response.status, 200);
}

async function openBuilder(page, kind) {
  await navigateWorkspace(page, kind === "pack" ? "Travel Packs" : "Proposals");
  await page.getByRole("button", {
    name: kind === "pack" ? /Istanbul editorial Travel Pack/ : /Istanbul with the Squad/,
  }).click();
  await page.getByRole("heading", {
    name: kind === "pack" ? "Istanbul editorial Travel Pack" : "Istanbul with the Squad",
    exact: true,
  }).waitFor();
  if (kind === "pack") {
    const coverLayout = page.getByLabel("Cover layout", { exact: true });
    const update = page.getByRole("button", { name: "Update Travel Pack", exact: true });
    await coverLayout.or(update).first().waitFor();
    if (await update.isVisible()) await update.click();
    await coverLayout.waitFor();
  }
}

async function selectLayout(page, layout) {
  const optionName = layout[0].toUpperCase() + layout.slice(1);
  const cover = page.getByLabel("Cover layout", { exact: true });
  await cover.click();
  await page.getByRole("option", { name: optionName, exact: true }).click();
  const sectionLayout = page.getByLabel("Layout", { exact: true }).first();
  await sectionLayout.click();
  await page.getByRole("option", { name: optionName, exact: true }).click();
}

async function assertPreviewFits(page, kind, layout, width) {
  const dialog = page.getByRole("dialog", { name: kind === "pack" ? "Travel Pack preview" : "Proposal preview" });
  await dialog.waitFor();
  // The preview loads its chunk and the server projection on demand.
  await dialog.locator(".twe-staff-document-preview .twe-travel-document").waitFor({ timeout: 15000 });
  const result = await dialog.evaluate((node) => {
    const frame = node.querySelector(".travel-plan-preview-frame");
    const document = node.querySelector(".twe-travel-document");
    const frameRect = frame?.getBoundingClientRect();
    const documentRect = document?.getBoundingClientRect();
    return {
      dialogClient: node.clientWidth,
      dialogScroll: node.scrollWidth,
      frameClient: frame?.clientWidth,
      frameScroll: frame?.scrollWidth,
      frameLeft: frameRect?.left,
      frameRight: frameRect?.right,
      documentLeft: documentRect?.left,
      documentRight: documentRect?.right,
      viewport: innerWidth,
      coverLayout: document?.getAttribute("data-cover-layout"),
      sectionLayouts: [...node.querySelectorAll(".twe-travel-document__section[data-layout]")]
        .map((section) => section.getAttribute("data-layout")),
    };
  });
  assert.equal(result.coverLayout, layout);
  assert.ok(result.sectionLayouts.includes(layout), `${kind} must render ${layout} sections`);
  assert.ok(result.dialogScroll <= result.dialogClient + 1, `${kind} ${layout} dialog overflow at ${width}: ${JSON.stringify(result)}`);
  assert.ok(result.frameScroll <= result.frameClient + 1, `${kind} ${layout} frame overflow at ${width}: ${JSON.stringify(result)}`);
  assert.ok(result.frameLeft >= -1 && result.frameRight <= result.viewport + 1, `${kind} frame escapes viewport at ${width}`);
  assert.ok(result.documentLeft >= -1 && result.documentRight <= result.viewport + 1, `${kind} document escapes viewport at ${width}`);
  return dialog;
}

try {
  for (const kind of kinds) {
    for (const width of widths) {
      console.log(`Checking ${kind} at ${width}px`);
      await reset();
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        hasTouch: width < 768,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.goto(origin, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
      await openBuilder(page, kind);
      for (const layout of layouts) {
        await selectLayout(page, layout);
        await page.getByRole("button", { name: "Preview", exact: true }).click();
        const dialog = await assertPreviewFits(page, kind, layout, width);
        if ([390, 1440].includes(width)) {
          for (const mode of ["desktop", "mobile"]) {
            await dialog.getByRole("button", { name: mode === "desktop" ? "Desktop" : "Mobile", exact: true }).click();
            await dialog.screenshot({
              path: path.join(output, `${kind}-${layout}-${mode}-${width}.png`),
            });
          }
        }
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
      }
      assert.deepEqual(pageErrors, []);
      await context.close();
    }
  }
  console.log(`Travel document layout screenshots: ${output}`);
} finally {
  await browser.close();
}
