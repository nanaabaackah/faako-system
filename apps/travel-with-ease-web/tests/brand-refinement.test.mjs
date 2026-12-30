import { existsSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { siteBranding } from "../src/lib/branding.js";
import { editorialValues } from "../../travel-with-ease-api/src/content/editorial-fields.js";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("public typography consistently uses TWE display and body fonts in journal", () => {
  const typography = read("../src/styles/typography.css");
  assert.match(typography, /--font-display: "Poiret One"/);
  assert.match(typography, /--font-body: "Quicksand"/);
  assert.match(typography, /--font-impact: "Inter"/);
  assert.match(typography, /--font-signature: "Sassy Frass"/);
  assert.match(typography, /body \.journal-detail \.journal-detail__header h1/);
  assert.match(typography, /body \.journal-detail \.journal-detail__content > p/);
  assert.match(typography, /body \.journal-detail[\s\S]*?font-family: var\(--font-body\)/);
  assert.match(typography, /body \.cinematic-hero h1 \{[\s\S]*?font-family: var\(--font-display\) !important;[\s\S]*?font-weight: var\(--font-display-weight, 400\) !important/);
  assert.match(typography, /-webkit-text-stroke: var\(--font-hero-stroke, 0\.03em\) currentColor/);
  assert.match(typography, /body \.cinematic-hero \.hero-signature \{/);
  assert.match(typography, /body \.journal-collection-grid \.journal-card h2 \{/);
  assert.match(typography, /font-size: clamp\(2\.65rem, 13vw, 15rem\)/);
  assert.match(typography, /font-size: clamp\(4\.25rem, 19vw, 6\.25rem\)/);
  const layout = read("../src/layouts/BaseLayout.astro");
  const fonts = read("../src/styles/fonts.css");
  assert.match(layout, /import "\.\.\/styles\/fonts\.css"/);
  for (const family of ["Inter", "Poiret One", "Quicksand", "Outfit", "Sassy Frass"])
    assert.match(fonts, new RegExp(`font-family: '${family}';[^}]*font-display: swap;[^}]*url\\('/fonts/[a-z-]+-latin-[0-9]+-normal\\.woff2'\\)`));
  for (const file of fonts.match(/\/fonts\/[a-z0-9-]+\.woff2/g)) assert.ok(existsSync(new URL("../public" + file, import.meta.url)), file);
  assert.doesNotMatch(layout, /fonts\.googleapis|DM\+Sans|Instrument\+Serif|Montserrat|Italiana/);
  assert.doesNotMatch(typography, /Montserrat/);
  const headers = read("../public/_headers");
  // Approved fonts are self-hosted; no third-party font origins are allowed.
  assert.doesNotMatch(headers, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(headers, /font-src 'self'/);
  assert.match(read("../src/components/CinematicHero.astro"), /hero-signature.*\{copy\.heroSignature\}/);
  assert.match(read("../src/styles/components/cinematic-hero.css"), /\.cinematic-hero__copy \{\s*width: 100%;/);
  assert.match(typography, /body \.cinematic-hero h1 \{\s*width: 100%;\s*max-width: none;/);
  assert.match(typography, /body \.cinematic-hero \.hero-signature \{[\s\S]*?width: 100%;[\s\S]*?white-space: normal;[\s\S]*?text-wrap: balance;/);
});

test("About attribution italic styling is scoped to the story page", () => {
  const component = read("../src/components/PublishedContent.astro");
  const css = read("../src/styles/components/published-content.css");
  assert.match(component, /story \? "published-content__attribution" : undefined/);
  assert.match(css, /\.published-content--story \.published-content__attribution \{\s*font-style: italic;/);
});

test("Contact heading uses the published display token and a responsive hierarchy", () => {
  const css = read("../src/styles/components/contact-page.css");
  assert.match(css, /font-family: var\(--font-display/);
  assert.match(css, /font-size: clamp\(2\.8rem, 6vw, 5\.8rem\)/);
  assert.doesNotMatch(css, /--font-heading/);
});

test("privacy preferences use native modal semantics, Escape support and a single consent preference", () => {
  const notice = read("../src/components/CookieNotice.astro");
  const styles = read("../src/styles/components/cookie-notice.css");
  assert.match(notice, /<dialog/);
  assert.match(notice, /aria-labelledby="cookie-preferences-title"/);
  assert.match(notice, /notice.showModal\(\)/);
  assert.match(notice, /if \(!savedChoice\(\)\) show\(\)/);
  assert.doesNotMatch(notice, /<aside/);
  assert.match(notice, /Close without saving/);
  assert.match(notice, /twe-cookie-consent-v1/);
  assert.doesNotMatch(notice, /twe-demo-cookie/);
  assert.match(styles, /background: #fff;/);
  assert.doesNotMatch(styles, /background: var\(--brand-cream\)/);
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*?\.cookie-notice__actions button,[\s\S]*?width: 100%/);
  assert.doesNotMatch(read("../src/components/PublicFooter.astro"), /<TravelFootprint/);
});

test("public dialogs and gallery lightboxes share overlay and focus tokens", () => {
  const global = read("../src/styles/global.css");
  const notice = read("../src/styles/components/cookie-notice.css");
  const masonry = read("../src/components/reactbits/Masonry.css");
  for (const token of ["--twe-dialog-backdrop", "--twe-dialog-control-size", "--twe-dialog-focus"])
    assert.match(global, new RegExp(token));
  assert.match(notice, /var\(--twe-dialog-backdrop\)/);
  assert.match(masonry, /var\(--twe-dialog-backdrop/);
  assert.match(masonry, /var\(--twe-dialog-focus/);
});

test("public mobile menu uses an accessible icon and a borderless vertical layout", () => {
  const layout = read("../src/layouts/BaseLayout.astro");
  const nav = read("../src/styles/components/scroll-navigation.css");
  assert.match(layout, /class="menu-toggle"[\s\S]*?aria-label="Menu"/);
  assert.match(layout, /class="menu-toggle__open"[\s\S]*?aria-hidden="true"/);
  assert.match(layout, /class="menu-toggle__close"[\s\S]*?aria-hidden="true"/);
  assert.match(nav, /@media \(max-width: 900px\)/);
  assert.match(nav, /flex-direction: column/);
  assert.match(nav, /border: 0/);
  assert.match(layout, /aria-expanded="false"/);
  assert.match(layout, /if \(event.key === "Escape" && mobile.matches\)/);
});

test("scrolled header uses the approved dark-mode symbol on brand navy", () => {
  const layout = read("../src/layouts/BaseLayout.astro");
  const nav = read("../src/styles/components/scroll-navigation.css");
  assert.match(layout, /src=\{branding\.headerLogo\}/);
  assert.match(layout, /src=\{branding\.scrolledLogo\}/);
  assert.match(nav, /\.site-header\.is-scrolled[\s\S]*?background: var\(--brand-navy\)/);
  assert.match(nav, /\.brand__symbol--scrolled[\s\S]*?object-fit: contain/);
  assert.match(nav, /\.site-header:not\(\.is-scrolled\) \.brand__wordmark--gold/);
});

test("public navigation hides on downward scroll and stays available for menus, search and keyboard focus", () => {
  const layout = read("../src/layouts/BaseLayout.astro");
  const nav = read("../src/styles/components/scroll-navigation.css");
  assert.match(layout, /const activationThreshold = 80/);
  assert.match(layout, /const directionTolerance = 12/);
  assert.match(layout, /delta > directionTolerance/);
  assert.match(layout, /delta < -directionTolerance/);
  assert.match(layout, /twe-mobile-menu-open/);
  assert.match(layout, /twe-search-open/);
  assert.match(layout, /header\.matches\(":focus-within"\)/);
  assert.match(layout, /window\.addEventListener\("hashchange", revealHeader\)/);
  assert.match(nav, /transform 330ms/);
  assert.match(nav, /prefers-reduced-motion: no-preference/);
});

test("brand color hierarchy and stacked hero actions preserve contrast", () => {
  const typography = read("../src/styles/typography.css");
  const hero = read("../src/styles/components/cinematic-hero.css");
  for (const token of ["--twe-heading-color", "--twe-copy-color", "--twe-label-color"])
    assert.ok(typography.includes(token));
  assert.match(typography, /body main \.cinematic-hero h1 \.hero-signature/);
  assert.match(typography, /body main \.journal-card \.journal-card__metadata/);
  assert.match(typography, /body main \.cinematic-enquiry__card p/);
  assert.match(typography, /body main :is\(\.featured-journeys, \.package-catalogue\) \.twe-package-ticket \.twe-ticket--front :is/);
  assert.match(typography, /\.twe-ticket__duration, \.twe-ticket__fee/);
  // Do not reintroduce high-specificity :not() exclusions: they override
  // the inverse cream/gold palette of cards nested in editorial wrappers.
  assert.match(typography, /:where\(p, li\):not\(:where\(\.eyebrow, \.journal-card__metadata\)\)/);
  assert.doesNotMatch(typography, /:is\(p, li\):not\(\.eyebrow\):not\(\.journal-card__metadata\)/);
  assert.match(hero, /@media \(max-width: 600px\)[\s\S]*?flex-direction: column/);
  assert.match(hero, /\.cinematic-hero__actions \.twe-content-link:not\(\.button\)/);
});

test("public pages use a white canvas without replacing the cream brand accent", () => {
  const global = read("../src/styles/global.css");
  assert.match(global, /--brand-canvas: #ffffff/);
  assert.match(global, /--brand-cream: #f4ede3/);
  assert.match(global, /body \{[\s\S]*?background: var\(--brand-canvas\)/);
  assert.match(read("../src/styles/components/traveller-reviews.css"), /background: var\(--brand-canvas\)/);
  assert.match(read("../src/styles/editorial.css"), /\.cream-footprint \{[\s\S]*?background: var\(--brand-navy\)/);
  assert.match(read("../src/styles/components/enquiry-wizard-page.css"), /background: var\(--brand-canvas\)/);
  assert.match(read("../src/styles/components/cinematic-enquiry.css"), /background: rgb\(255 255 255 \/ 92%\)/);
  assert.match(read("../src/styles/components/public-controls.css"), /background: var\(--brand-surface\)/);
  assert.doesNotMatch(read("../src/styles/components/journal-listing.css"), /background:\s*#fff(?:9ef|af2)/);
  assert.doesNotMatch(read("../src/styles/components/accordion.css"), /background:\s*#(?:eee4d5|fffaf3)/);
  assert.match(read("../src/styles/editorial.css"), /\.twe-content-link\.button \{[\s\S]*?background: var\(--brand-gold\)/);
});

test("mobile menu matches approved full-screen reference without hiding important pages", () => {
  const layout = read("../src/layouts/BaseLayout.astro");
  const css = read("../src/styles/components/scroll-navigation.css");
  const hero = read("../src/styles/typography.css");
  assert.doesNotMatch(layout, /\["\/",/);
  assert.doesNotMatch(layout, /\["\/contact",/);
  assert.match(layout, /\["\/journal", copy\.navJournal\]/);
  assert.equal(editorialValues("site-appearance").navJournal, "Journal");
  assert.equal(editorialValues("site-appearance", { navJournal: "Travel stories" }).navJournal, "Travel stories");
  assert.match(css, /nav\[data-collapsed="true"\] \{\s*display: none/);
  assert.match(css, /position: fixed;[\s\S]*?height: 100dvh/);
  assert.match(css, /border-bottom: 1px solid rgb\(244 237 227 \/ 18%\)/);
  assert.match(css, /\.nav-cta \{[\s\S]*?background: var\(--brand-gold\)/);
  assert.match(layout, /<div class="nav-actions">[\s\S]*?<SiteSearch \/>[\s\S]*?<ContentLink button class="nav-cta"/);
  const search = read("../src/components/SiteSearch.astro");
  const searchCss = read("../src/styles/components/site-search.css");
  assert.match(search, /Search01Icon/);
  assert.doesNotMatch(search, /<svg/);
  assert.match(searchCss, /\.site-header\.is-scrolled \.site-search__trigger/);
  assert.match(searchCss, /visibility: hidden/);
  assert.match(hero, /--font-impact: "Inter"/);
  assert.match(hero, /font-size: clamp\(2\.65rem, 13vw, 15rem\)/);
  assert.match(hero, /body \.site-header-shell \.site-header nav a \{[\s\S]*?font-weight: 800/);
  assert.match(layout, /twe-mobile-menu-open/);
});

test("approved heading choices preserve the default Poiret stroke without applying it to other fonts", () => {
  const defaults = siteBranding();
  assert.match(defaults.cssVariables, /--font-display-weight: 400;/);
  assert.match(defaults.cssVariables, /--font-display-stroke: 0\.024em;/);
  assert.match(defaults.cssVariables, /--font-hero-stroke: 0\.03em;/);
  assert.equal(defaults.fonts.heading, "poiret-one");
  assert.equal(defaults.fonts.body, "quicksand");
  for (const headingFont of ["quicksand","inter","outfit"]) {
    const chosen = siteBranding({branding:{headingFont,bodyFont:"inter"}});
    assert.equal(chosen.fonts.heading,headingFont);
    assert.match(chosen.cssVariables,/--font-display-weight: 700;/);
    assert.match(chosen.cssVariables,/--font-display-stroke: 0;/);
    assert.match(chosen.cssVariables,/--font-hero-stroke: 0;/);
  }
  assert.equal(siteBranding({branding:{headingFont:"constructor",bodyFont:"__proto__"}}).fonts.heading,"poiret-one");
  assert.equal(editorialValues("home").heroSignature,"A Little More You");
  assert.equal(editorialValues("home",{heroSignature:"Travel your way"}).heroSignature,"Travel your way");
});

test("existing public overlays share bounded sizing and backdrop dismissal", () => {
  const global = read("../src/styles/global.css");
  assert.match(global, /html:has\(:is\(\.cookie-notice,\.collection-lightbox,\.traveller-reviews__dialog,\.site-search\)\[open\]\)/);
  for (const component of ["CookieNotice", "ImageGallery", "TravellerReviews", "SiteSearch"]) {
    assert.match(read("../src/components/" + component + ".astro"), /getBoundingClientRect\(\)/);
  }
  for (const sheet of ["collections", "traveller-reviews", "site-search", "cookie-notice"]) {
    assert.match(read("../src/styles/components/" + sheet + ".css"), /var\(--twe-dialog-backdrop\)/);
  }
  assert.match(read("../src/components/reactbits/Masonry.jsx"), /previousInert\.forEach/);
});

test("public modal controls use the existing Hugeicons assets and preserve action labels", () => {
  assert.match(read("../src/components/SiteSearch.astro"), /data-site-search-close><HugeiconsIcon icon=\{Cancel01Icon\}/);
  assert.match(read("../src/components/TravellerReviews.astro"), /data-review-close><HugeiconsIcon icon=\{Cancel01Icon\}/);
  const gallery = read("../src/components/ImageGallery.astro");
  for (const icon of ["Cancel01Icon", "ArrowLeft01Icon", "ArrowRight01Icon"]) assert.ok(gallery.includes("icon={" + icon + "}"));
});

test("published brand colours and buttons reach the website as variables", async () => {
  const { siteBranding } = await import("../src/lib/branding.js");
  assert.doesNotMatch(siteBranding({ branding: {} }).cssVariables, /--brand-|--twe-radius-button/);
  const custom = siteBranding({ branding: { colors: { primary: "#123456" }, buttonShape: "square" } }).cssVariables;
  assert.match(custom, /--brand-navy: #123456;/);
  assert.match(custom, /--twe-radius-button: 2px;/);
  const layout = read("../src/layouts/BaseLayout.astro");
  assert.match(layout, /<html lang="en-GH" style=\{branding\.cssVariables\}>/);
  // Brand colours come from variables, not repeated HEX values.
  for (const file of ["package-experience.css", "journal-listing.css", "closing-cta.css"])
    assert.doesNotMatch(read(`../src/styles/components/${file}`), /#010c33|#d8b56a|#f4ede3/i);
});
