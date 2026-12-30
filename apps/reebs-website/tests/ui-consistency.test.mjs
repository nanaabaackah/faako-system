import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("card and button arrows are icons, not → glyphs (UI-15)", () => {
  for (const path of [
    "src/components/home/HomeServicesSection.jsx",
    "src/components/home/HomeFeaturedRentalsSection.jsx",
    "src/components/home/HomeShopHighlightsSection.jsx",
    "src/components/home/HomeHeroSection.jsx",
    "src/views/Rentals/Rentals.jsx",
    "src/views/Shop/Shop.jsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /→/, path);
    assert.match(source, /icon=\{faArrowRight\}/, path);
  }
  assert.match(read("src/styles/global.css"), /\.cta-arrow-icon \{/);
});

test("one close icon: faTimes and faXmark are CloseCircle, like the portal (UI-10)", () => {
  const icons = read("src/icons/iconSet.js");
  assert.match(icons, /export const faTimes = CloseCircle;/);
  assert.match(icons, /export const faXmark = CloseCircle;/);
});

test("header, filter, pager, back and social controls are at least 44px (UI-18)", () => {
  const rule = (css, selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `${selector} has a rule`);
    return css.slice(start, css.indexOf("}", start));
  };
  const navbar = read("src/components/Navbar/Navbar.css");
  for (const selector of [".navbar-icon-btn", ".navbar-mobile-toggle", ".navbar-search-btn-mobile", ".navbar-search-close"]) {
    const body = rule(navbar, selector);
    assert.match(body, /width: 44px;/, `${selector} width`);
    assert.match(body, /height: 44px;/, `${selector} height`);
  }
  assert.match(rule(navbar, ".navbar-currency-select-mobile"), /min-height: 44px;/);
  assert.match(rule(navbar, ".navbar-search-clear::before"), /inset: -3px;/);
  assert.match(rule(read("src/views/Rentals/Rentals.css"), ".filter-chip"), /min-height: 44px;/);
  assert.match(rule(read("src/views/RentalItem/RentalItem.css"), ".rental-item-page .breadcrumb-back"), /min-height: 44px;/);
  assert.match(rule(read("src/views/Shop/Shop.css"), ".shop-category-pagination .table-pagination-controls button"), /min-height: 44px;/);
  const contact = read("src/views/Contact/Contact.css");
  const socials = contact.slice(contact.lastIndexOf(".contact-shell .contact-socials a {"));
  assert.match(socials, /width: 44px;\n  height: 44px;/);
});

test("dropdowns show a plain chevron, not the turned ArrowRight4 (UI-12)", () => {
  const css = read("src/styles/global.css");
  assert.match(css, /\n\.ui-dropdown-field \.ui-dropdown-field__caret svg \{\n  display: none;/);
  assert.match(css, /\n\.ui-dropdown-field \.ui-dropdown-field__caret::before \{\n  content: "";/);
});

test("currency picker and mobile menu are named and linked, contents label meets contrast (WEB-06)", () => {
  const navbar = read("src/components/Navbar/Navbar.jsx");
  // SelectField reads ariaLabel; a plain aria-label fell back to "Select option".
  assert.match(navbar, /inputClassName=\{`navbar-currency-select \$\{className\}`\.trim\(\)\}\n\s+ariaLabel="Currency"/);
  assert.match(navbar, /aria-controls="navbar-mobile-panel"/);
  assert.match(navbar, /<div id="navbar-mobile-panel" className=/);
  const policy = read("src/styles/Policy.css");
  const label = policy.slice(policy.indexOf(".legal-toc-label {"), policy.indexOf("}", policy.indexOf(".legal-toc-label {")));
  assert.match(label, /color: rgba\(var\(--ink-rgb\), 0\.68\);/);
});

test("no cart, checkout, payment or booking wording while commerce is paused (WEB-07)", () => {
  const banner = read("src/components/CookieBanner/CookieBanner.jsx");
  assert.match(banner, /const ESSENTIAL_SUMMARY = STOREFRONT_CART_ENABLED\n\s+\?/);
  assert.match(banner, /: "Essential storage keeps your form drafts, currency choice and sign-in secure\. Optional analytics helps us improve the site\.";/);
  assert.doesNotMatch(banner.slice(banner.indexOf("return (")), /cart|checkout|payment/i, "the markup uses the constants only");
  const footer = read("src/components/Footer/Footer.jsx");
  assert.match(footer, /\.\.\.\(REEBS_PUBLIC_COMMERCE\.bookingEnabled\n\s+\? \[\n\s+\{ to: '\/customer-login', label: 'Continue booking' \},\n\s+\{ to: '\/book', label: 'Booking portal' \},/);
});

test("the footer logo reserves the logo's real 600x253 ratio", () => {
  // width 176 with height 96 reserved a box 17 px too tall until the image loaded.
  const footer = read("src/components/Footer/Footer.jsx");
  assert.match(footer, /src="\/imgs\/brand\/reebs_logo2\.webp"\s+alt="REEBS Logo"\s+width="176"\s+height="74"/);
});

test("the framed page scrolls only vertically, and footer rates wrap (WEB-03)", () => {
  const main = read("src/styles/global.css").match(/\n\.main \{[^}]*\}/)[0];
  assert.match(main, /overflow-x: hidden;/);
  assert.match(main, /overflow-y: auto;/);
  const rates = read("src/components/Footer/Footer.css").match(/\n\.footer-rates-row \{[^}]*\}/)[0];
  assert.match(rates, /flex-wrap: wrap;/);
  assert.doesNotMatch(rates, /overflow-x: auto/);
  assert.doesNotMatch(read("src/components/Footer/Footer.jsx"), /footer-rates-row"[^>]*tabIndex/);
});
