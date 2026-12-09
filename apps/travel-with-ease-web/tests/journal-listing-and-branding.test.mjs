import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { siteBranding, footerBranding } from "../src/lib/branding.js";
import approved from "../content/approved-public-release.json" with { type: "json" };
const read = name => readFileSync(new URL("../src/" + name, import.meta.url), "utf8");

test("navigation brand derivatives preserve visible pixels within transfer budgets", async () => {
  const assets = [
    ["Primary gold", .7], ["navy symbol", .2], ["dark mode symbol", .2], ["midnight primary", .2],
  ];
  for (const [name, ratio] of assets) {
    const png = fileURLToPath(new URL(`../public/brand/${name}.png`, import.meta.url));
    const webp = fileURLToPath(new URL(`../public/brand/${name}.webp`, import.meta.url));
    assert.ok(statSync(webp).size < statSync(png).size * ratio, `${name} derivative exceeds its transfer budget`);
    const [pngMeta, webpMeta] = await Promise.all([sharp(png).metadata(), sharp(webp).metadata()]);
    assert.deepEqual([webpMeta.width, webpMeta.height], [pngMeta.width, pngMeta.height]);
    const [left, right] = await Promise.all([sharp(png).ensureAlpha().raw().toBuffer(), sharp(webp).ensureAlpha().raw().toBuffer()]);
    for (let index = 0; index < left.length; index += 4) {
      if (!left[index + 3] && !right[index + 3]) continue;
      if (!left.subarray(index, index + 4).equals(right.subarray(index, index + 4))) assert.fail(`${name} changed a visible pixel`);
    }
  }
});

test("Journal listing follows chosen contemporary editorial design and uses every published story", () => {
  const source = read("components/JournalListing.astro");
  const styles = read("styles/components/journal-listing.css");
  const collection = approved.pages.journal.articles;
  assert.ok(collection.length >= 8);
  assert.match(source, /journal-landing__spotlight-grid/);
  assert.match(source, /journal-landing__hero/);
  assert.match(source, /journal-landing__rail/);
  assert.match(source, /journal-landing__archive-grid/);
  assert.match(source, /orderedItems\.map\(item => \(/);
  assert.match(source, /find\(item => item\.featuredOnJournal\)/);
  assert.match(source, /CollectionFilters client:load scope="journal-archive"/);
  assert.match(styles, /body main \.journal-landing__hero h3 \{ color:#fff; \}/);
  assert.match(styles, /body main \.journal-landing__hero p \{ color:#f5f1e8; \}/);
  assert.match(source, /data-category=\{item\.category/);
  assert.match(source, /data-series=\{item\.series/);
  assert.match(source, /<PlacedImage image=\{feature\.image\}/);
  assert.match(source, /\{copy\.featuredHeading\}/);
  assert.match(source, /\{copy\.archiveHeading\}/);
  assert.match(styles, /@media\(max-width:700px\)/);
  assert.match(styles, /@media\(max-width:420px\)/);
  assert.doesNotMatch(source, /\bemoji\b|\bLorem ipsum\b|fake view/i);
});

test("branding defaults remain TWE Poiret/Quicksand and approved logos", () => {
  const actual = siteBranding(null);
  assert.match(actual.cssVariables, /Poiret One/);
  assert.match(actual.cssVariables, /Quicksand/);
  assert.equal(actual.headerLogo, "/brand/Primary gold.webp");
  assert.equal(actual.scrolledLogo, "/brand/dark mode symbol.webp");
  assert.equal(actual.footerLogo, "/brand/midnight primary.webp");
  assert.equal(actual.favicon, null);
  assert.equal(actual.socialImage, null);
});

test("branding accepts only approved fonts and local published logo references", () => {
  const id = "40000000-0000-4000-8000-000000000001";
  const brand = siteBranding({ branding: {
    headingFont: "outfit", bodyFont: "inter",
    headerLogo: {src: "/media/" + id + ".webp"},
    scrolledLogo: {src:"https://untrusted.invalid/logo.webp"},
    footerLogo: {src:"javascript:alert(1)"},
    favicon: {src: "/media/" + id + ".webp"},
    socialImage: {src: "/media/" + id + "-social.jpg", alt:"TWE"}
  }});
  assert.match(brand.cssVariables, /Outfit/);
  assert.match(brand.cssVariables, /Inter/);
  assert.equal(brand.headerLogo, "/media/" + id + ".webp");
  assert.equal(brand.scrolledLogo, "/brand/dark mode symbol.webp");
  assert.equal(brand.footerLogo, "/brand/midnight primary.webp");
  assert.equal(brand.favicon, "/media/" + id + ".webp");
  assert.equal(brand.socialImage.src, "/media/" + id + "-social.jpg");
  const blocked = siteBranding({branding: {headingFont:"url(https://bad.invalid)",bodyFont:"serif"}});
  assert.match(blocked.cssVariables, /Poiret One/);
  assert.match(blocked.cssVariables, /Quicksand/);
});

test("CMS Brand & Appearance uses existing private media library and publication workflow", () => {
  const control = readFileSync(new URL("../../travel-with-ease-portal/src/components/BrandAppearance.jsx",import.meta.url), "utf8");
  const editor = readFileSync(new URL("../../travel-with-ease-portal/src/components/WebsiteContent.jsx",import.meta.url), "utf8");
  const base = read("layouts/BaseLayout.astro");
  const footer = read("components/PublicFooter.astro");
  assert.match(control,/Brand assets/);
  assert.match(control,/Open asset library/);
  assert.match(control,/<MediaLibrary key=\{picker\} api=\{api\} session=\{session\} assetKind="brand"/);
  assert.match(control,/Heading font/);
  assert.match(control,/Body font/);
  assert.match(editor,/featuredOnJournal/);
  assert.match(editor,/<BrandAppearance branding=\{body\.branding\}/);
  assert.match(base,/src=\{branding\.headerLogo\}/);
  assert.match(base,/src=\{branding\.scrolledLogo\}/);
  assert.match(base,/style=\{branding\.cssVariables\}/);
  assert.match(footer,/src=\{branding\.footerLogo\}/);
});

test("logo dimensions are independently bounded and safe in published CSS", () => {
  const chosen = siteBranding({ branding: { logoSizes: { headerDesktop: 170, headerMobile: 100, scrolledDesktop: 50, scrolledMobile: 40, footerDesktop: 220, footerMobile: 140 } } });
  assert.match(chosen.cssVariables, /--twe-logo-header-desktop: 170px/);
  assert.match(chosen.cssVariables, /--twe-logo-header-mobile: 100px/);
  assert.match(chosen.logoVariables, /--twe-logo-footer-mobile: 140px/);
  assert.match(siteBranding({branding:{logoSizes:{headerDesktop:"bad",scrolledMobile:200}}}).logoVariables, /--twe-logo-header-desktop: 160px/);
});

test("footer respects saved selection, explicit reset, legacy fallback and cache revision", () => {
  const first = "/media/11111111-1111-4111-8111-111111111111.webp";
  const second = "/media/22222222-2222-4222-8222-222222222222.webp";
  const legacy = { branding: { footerLogo: { src: first }, logoSizes: { footerDesktop: 200 } } };
  assert.equal(footerBranding(null, legacy).footerLogo, first);
  assert.equal(footerBranding({ branding: {} }, legacy).footerLogo, first);
  assert.equal(footerBranding({ branding: { footerLogo: { src: second, revision: "abcdef1234567890" } } }, legacy).footerLogo, second + "?v=abcdef1234567890");
  assert.equal(footerBranding({ branding: { footerLogoSet: true, footerLogo: null } }, legacy).footerLogo, "/brand/midnight primary.webp");
  assert.match(footerBranding({ branding: { logoSizes: { footerMobile: 140 } } }, legacy).logoVariables, /--twe-logo-footer-mobile: 140px/);
});
