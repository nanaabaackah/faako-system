import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildHoldingPage } from "../scripts/build-holding.mjs";
import { legalText, legalSections } from "../src/lib/legal-content.js";

const rootDirectory = fileURLToPath(new URL("../", import.meta.url));
const launcher = path.join(rootDirectory, "scripts", "build-site.mjs");

test("holding page publishes only allowlisted assets and reviewed legal pages without any functional website", async () => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), "twe-holding-"));
  try {
    const outputDirectory = path.join(scratch, "dist");
    await buildHoldingPage({ rootDirectory, outputDirectory });
    const files = (await readdir(outputDirectory)).sort();
    assert.deepEqual(files, [
      "404.html", "_headers", "_redirects", "brand", "favicon.ico",
      "holding.css", "index.html", "legal.css", "media", "privacy.html", "robots.txt", "terms.html",
    ].sort());
    const html = await readFile(path.join(outputDirectory, "index.html"), "utf8");
    assert.match(html, /noindex, nofollow/);
    assert.match(html, /https:\/\/wa\.me\/233208387020/);
    assert.match(html, /mailto:info@travelwitheasegh\.com/);
    assert.match(html, /The best journeys are worth the wait/);
    assert.match(html, /Our website is currently under construction/);
    assert.match(html, /class="signature">A Little More You/);
    assert.match(html, /family=Poiret\+One/);
    assert.match(html, /family=Quicksand/);
    assert.match(html, /family=Sassy\+Frass/);
    assert.match(html, /family=Inter/);
    assert.match(html, /<svg class="action-icon" aria-hidden="true"/);
    assert.doesNotMatch(html, /↗|·/);
    assert.doesNotMatch(html, /Google Drive|drive-note|private staff content portal/);
    assert.match(html, /href="mailto:info@travelwitheasegh\.com\?subject=Travel%20enquiry">Send us an email/);
    assert.match(html, /class="contact-email">info@travelwitheasegh\.com<\/p>/);
    assert.match(html, /href="\/privacy"/);
    assert.match(html, /href="\/terms"/);
    const approved = JSON.parse(await readFile(path.join(rootDirectory,"content","approved-public-release.json"),"utf8")).pages;
    for (const slug of ["privacy","terms"]) {
      const legal = await readFile(path.join(outputDirectory,slug+".html"),"utf8");
      assert.match(legal, /<section class="published-content">/);
      assert.match(legal, /href="\/legal\.css"/);
      assert.doesNotMatch(legal, /<script|<form|googletagmanager/);
      assert.ok(legal.includes(legalSections(approved[slug], slug === "terms")));
      for (const entry of approved[slug].entries) {
        assert.ok(legal.includes(entry.heading.replaceAll("&","&amp;")), "Missing reviewed entry: "+entry.heading);
      }
      assert.ok(!legal.includes("Our website is currently under construction"));
    }
    const privacy = await readFile(path.join(outputDirectory,"privacy.html"),"utf8");
    assert.match(privacy, /Google API Limited Use/);
    assert.match(privacy, /href="mailto:info@travelwitheasegh\.com"/);
    assert.match(privacy, /href="mailto:notifications@travelwitheasegh\.com"/);
    const terms = await readFile(path.join(outputDirectory, "terms.html"), "utf8");
    assert.match(terms, /id="planning-terms"/);
    assert.match(terms, /id="package-terms"/);
    assert.match(privacy, /including the Limited Use requirements/);
    assert.match(privacy, /3 December 2026/);
    const legalCss = await readFile(path.join(outputDirectory, "legal.css"), "utf8");
    assert.ok(legalCss.includes(await readFile(path.join(rootDirectory, "src/styles/components/published-content.css"), "utf8")));
    assert.ok(legalCss.includes(await readFile(path.join(rootDirectory, "src/styles/typography.css"), "utf8")));
    const css = await readFile(path.join(outputDirectory, "holding.css"), "utf8");
    assert.match(css, /--brand-navy:#010c33/);
    assert.match(css, /--brand-cream:#f4ede3/);
    assert.match(css, /--brand-gold:#d8b56a/);
    assert.match(css, /--twe-radius-button:6px/);
    assert.match(css, /--font-display:"Poiret One"/);
    assert.match(css, /--font-body:"Quicksand"/);
    assert.match(css, /--font-signature:"Sassy Frass"/);
    assert.match(css, /--font-impact:"Inter"/);
    assert.doesNotMatch(css, /Georgia|border-radius:999px/);
    assert.doesNotMatch(html, /<script|\/api\/|googletagmanager|\/packages|<form/i);
    assert.equal(await readFile(path.join(outputDirectory, "404.html"), "utf8"), html);
    const redirects = await readFile(path.join(outputDirectory, "_redirects"), "utf8");
    assert.ok(redirects.split("\n").every(line => !line.trim() || line.trim().startsWith("#")), "Holding legal routes must use native clean URLs without rewrite loops");
    const headers = await readFile(path.join(outputDirectory, "_headers"), "utf8");
    assert.match(headers, /X-Robots-Tag: noindex, nofollow/);
    assert.match(headers, /Cache-Control: no-store, no-transform/);
    assert.match(headers, /Content-Security-Policy: default-src 'none';/);
    assert.doesNotMatch(headers, /script-src/);
    assert.match(await readFile(path.join(outputDirectory, "_headers"), "utf8"), /font-src .*https:\/\/fonts\.gstatic\.com/);
    for (const name of ["brand/logo.png", "brand/Primary gold.png", "media/hero.webp", "media/mobile.webp"]) {
      assert.ok((await stat(path.join(outputDirectory, name))).size > 1000);
    }
    assert.deepEqual(
      await readFile(path.join(outputDirectory, "brand/Primary gold.png")),
      await readFile(path.join(outputDirectory, "brand/logo.png")),
      "The canonical email logo and holding-page alias must remain identical",
    );
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("holding mode fails outside production and never conceals staging", () => {
  for (const environment of ["staging", "development", "test", ""]) {
    const result = spawnSync(process.execPath, [launcher], {
      cwd: rootDirectory,
      encoding: "utf8",
      env: { ...process.env, PUBLIC_APP_ENV: environment, TWE_HOLDING_PAGE: "true" },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /holding page may only be built/);
  }
});

test("invalid holding flag fails explicitly", () => {
  const result = spawnSync(process.execPath, [launcher], {
    cwd: rootDirectory,
    encoding: "utf8",
    env: { ...process.env, PUBLIC_APP_ENV: "production", TWE_HOLDING_PAGE: "yes" },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /TWE_HOLDING_PAGE must be/);
});

test("shared legal renderer preserves formatting, currency and safe links", () => {
  const result = legalText("**Bold** <script>alert(1)</script>\n\n1. GHS 150\n2. info@travelwitheasegh.com\n3. https://dpc.gov.gh");
  assert.match(result, /<strong>Bold<\/strong>/);
  assert.doesNotMatch(result, /<script>/);
  assert.match(result, /&lt;script&gt;/);
  assert.match(result, /<ol start="1">/);
  assert.match(result, /data-twe-money="15000"/);
  assert.match(result, /href="mailto:info@travelwitheasegh\.com"/);
  assert.match(result, /href="https:\/\/dpc\.gov\.gh"/);
});
