import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// WCAG relative luminance and contrast, for the colours fixed in UI-07.
const luminance = (hex) => {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16) / 255);
  const [r, g, b] = channels.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// The light active tint is color-mix(accent #ff9932 14%, white 86%).
const activeTint = "#" + [0xff, 0x99, 0x32].map((v) => Math.round(v * 0.14 + 255 * 0.86).toString(16).padStart(2, "0")).join("");

test("every admin page gets one main landmark from the shell (UI-07)", () => {
  const shell = read("app/AppShell.jsx");
  assert.doesNotMatch(shell, /ErpPageContent as="div"/);
  assert.match(shell, /<ErpPageContent id="main" className="portal-app-content__body">/);
  assert.doesNotMatch(read("pages/AdminDashboard/AdminDashboard.jsx"), /<main\b/);
  assert.match(shell, /<footer className="ui-bottom-bar-shell portal-app-bottom-bar-shell">/);
  assert.match(read("components/AdminBottomNav/AdminBottomNav.jsx"), /<header className="reebs-quick-access-shell">/);
});

test("the sidebar list holds only list items (UI-07)", () => {
  assert.doesNotMatch(read("components/PortalSidebar/PortalSidebar.jsx"), /role="presentation"/);
});

test("the light active sidebar label meets 4.5:1 (UI-07)", () => {
  // PortalSidebar.css stays the bare shared import (Water's boundary test).
  assert.equal(read("components/PortalSidebar/PortalSidebar.css").trim(), '@import "@faako/ui/reebs-sidebar.css";');
  const css = read("styles/admin.css");
  const ink = css.match(/body\.admin-theme \.portal-app-shell \{\s*--portal-sidebar-link-active-ink:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(ink, "portal sets its own light active ink");
  assert.ok(contrast(ink, activeTint) >= 4.5, `${ink} on ${activeTint} is ${contrast(ink, activeTint).toFixed(2)}:1`);
});

test("Stock rows are not buttons around other controls, and say low or out in words (UI-07, UI-02)", () => {
  const stock = read("pages/Admin/Admin.jsx");
  const row = stock.slice(stock.indexOf("{paginatedInventory.map((item, index) => {"), stock.indexOf("<tfoot"));
  assert.doesNotMatch(row, /role="button"/);
  assert.doesNotMatch(row, /type="checkbox"/);
  assert.match(row, /<TableSelectionCheckbox/);
  assert.match(row, /className="admin-product-name inventory-row-open"/);
  assert.match(row, /word: "Low"/);
  assert.match(row, /word: "Out"/);
  assert.match(row, /className={`inventory-stock-status is-\${stockNote.status}`}/);
});

test("action columns have a header screen readers can read (UI-07)", () => {
  for (const path of ["pages/Admin/Admin.jsx", "pages/AdminRoles/AdminRoles.jsx"]) {
    assert.doesNotMatch(read(path), /<th[^>]*aria-label="Actions"\s*\/>/, path);
  }
});

test("the Business settings definition list holds only term groups (UI-07)", () => {
  const settings = read("pages/AdminSettings/AdminSettings.jsx");
  const list = settings.slice(settings.indexOf('<dl className="settings-regional__list">'), settings.indexOf("</dl>"));
  assert.ok(list.length > 0);
  assert.doesNotMatch(list, /<p\b/);
});

test("sign-in and password reset use the plain portal frame, not the website shell (UI-08)", () => {
  const shell = read("app/AppShell.jsx");
  for (const storefront of ["Navbar", "CartOverlay", "PartyConfetti", "BackToTop", "components/Footer"]) {
    assert.doesNotMatch(shell, new RegExp(storefront), storefront);
  }
  assert.match(shell, /<header className="portal-auth-header">/);
});

test("figures are text, not headings, and section titles follow the page h1 as h2 (heading order)", () => {
  const pages = {
    "pages/Admin/Admin.jsx": ["{stockHealthTitle}", "{categoryUnitsTitle}", "Pending stock item edits"],
    "pages/AdminSettings/AdminSettings.jsx": ["System preferences", "Business details", "Stock defaults"],
    "pages/AdminRoles/AdminRoles.jsx": ["User directory"],
    "pages/AdminMaintenance/AdminMaintenance.jsx": ["Maintenance log"],
  };
  for (const [path, titles] of Object.entries(pages)) {
    const source = read(path);
    // A number or amount in a heading tag is what broke the order.
    assert.doesNotMatch(source, /<h[1-6][^>]*>\{(users\.length|maintenanceStats\.|primaryInventoryStats\.totalUnits|primaryAttentionCount|loading \? "\.\.\." : totalActiveSessions|getSessionCount)/, path);
    assert.doesNotMatch(source, /<h[1-6] className="inventory-kpi-value/, path);
    for (const title of titles) {
      assert.ok(new RegExp(`<h2[^>]*>${title.replace(/[{}.]/g, "\\$&")}</h2>`).test(source), `${path}: "${title}" is an h2`);
    }
  }
  assert.match(read("styles/admin.css"), /:where\(\.admin-figure\) \{/);
});

test("Stock sorts show icons, not ↕ ↑ ↓ glyphs, and announce the order with aria-sort (UI-15)", () => {
  const stock = read("pages/Admin/Admin.jsx");
  const indicator = stock.slice(stock.indexOf("const sortIndicator = (key) =>"), stock.indexOf("const ariaSortFor"));
  assert.doesNotMatch(indicator, /[↕↑↓]/);
  assert.match(indicator, /faSortUp/);
  const headers = stock.match(/<th [^>]*>\s*<button type="button" className="sort-header"/g) || [];
  assert.ok(headers.length >= 7, `found ${headers.length} sortable headers`);
  for (const header of headers) assert.match(header, /aria-sort=\{ariaSortFor\("/);
  assert.doesNotMatch(stock, /<span className="sort-indicator">/, "the icon wrapper is aria-hidden");
});

test("one close icon: faTimes and faXmark are CloseCircle, like the shared drawer and toasts (UI-10)", () => {
  const icons = read("icons/iconSet.js");
  assert.match(icons, /export const faTimes = CloseCircle;/);
  assert.match(icons, /export const faXmark = CloseCircle;/);
});

test("v1 primary actions use the shared ERPPrimaryAction, so they look the same everywhere (UI-11)", () => {
  const settings = read("pages/AdminSettings/AdminSettings.jsx");
  for (const label of ["Save preferences", "Save profile"]) assert.match(settings, new RegExp(`<ERPPrimaryAction[^>]*>\\s*${label}`));
  assert.match(settings, /<ERPPrimaryAction[\s\S]{0,200}loading=\{configSaving\}/);
  assert.match(settings, /<ERPPrimaryAction[\s\S]{0,200}loading=\{stockDefaultsSaving\}/);
  const roles = read("pages/AdminRoles/AdminRoles.jsx");
  assert.doesNotMatch(roles, /className="(bookings|customers)-primary"/);
  assert.match(roles, /<ERPPrimaryAction[\s\S]{0,300}Add user/);
  const stock = read("pages/Admin/Admin.jsx");
  assert.doesNotMatch(stock, /className="admin-approval-btn"/);
});

test("v1 controls get a 44px target, and small ones a 44px hit layer (UI-18)", () => {
  const css = read("styles/admin.css");
  const start = css.indexOf("/* 44px touch targets on the v1 pages (UI-18");
  assert.ok(start >= 0, "the UI-18 block exists");
  const block = css.slice(start);
  for (const selector of [
    ".ui-erp-action--md",
    ".admin-primary",
    ".admin-chip",
    ".table-pagination-controls button",
    ".settings-tabs button",
    ".inventory-tab-button",
    ".roles-menu-trigger",
    ".portal-sidebar__toggle-btn",
    ".inventory-menu-trigger",
    ".inventory-admin-settings-icon-button",
  ]) {
    assert.ok(block.includes(selector), `${selector} has a 44px rule`);
  }
  assert.match(block, /body\.admin-theme \.portal-app-shell :is\([^)]*\) \{\n {2}min-height: 44px;/);
  // A 20px Remove text gets 12px above and below (44px); a 32px row menu 6px each side.
  assert.match(block, /\.settings-stock-unit-list button::before \{\n {2}content: "";\n {2}position: absolute;\n {2}inset: -12px -8px;/);
  assert.match(block, /\.inventory-menu-trigger::before \{\n {2}content: "";\n {2}position: absolute;\n {2}inset: -6px;/);
  // The whole filter card opens the list, not only its value line.
  assert.match(block, /\.inventory-register-filter-select :is\(\.ui-dropdown-field, \.ui-dropdown-field__shell\) \{\n {2}position: static;/);
  assert.match(block, /\.inventory-register-filter-trigger::before \{\n {2}content: "";\n {2}position: absolute;\n {2}inset: 0;/);
  assert.match(read("pages/Admin/styles/AdminInventoryRegister.css"), /\.inventory-register-filter-select \{\n {2}position: relative;/);
  // Show password sits inside the field (36-38px); 4px each side reaches 44px.
  const login = read("pages/Login/Login.css");
  assert.match(login, /\.login-toggle \{\n {2}position: absolute;/);
  assert.match(login, /\.login-toggle::before \{\n {2}content: "";\n {2}position: absolute;\n {2}inset: -4px;/);
  assert.match(read("pages/ResetPassword/ResetPassword.css"), /@import "\.\.\/Login\/Login\.css";/);
});

test("the pending edit card follows the theme, so dark mode is not a pale card with pale text", () => {
  const css = read("styles/admin.css");
  const card = css.slice(css.indexOf(".admin-approval-item {"), css.indexOf("}", css.indexOf(".admin-approval-item {")));
  assert.match(card, /background: var\(--admin-surface,/);
  assert.match(card, /border: 1px solid var\(--admin-border,/);
  assert.match(card, /color: var\(--admin-text,/);
  const meta = css.slice(css.indexOf(".admin-approval-meta {"), css.indexOf("}", css.indexOf(".admin-approval-meta {")));
  assert.match(meta, /color: var\(--admin-muted,/);
  assert.doesNotMatch(meta, /opacity/);
});

test("Business settings: two fields a row, a divider instead of a nested Save card, space under descriptions (UI-17)", () => {
  const css = read("pages/AdminSettings/AdminSettings.css");
  const actions = css.slice(css.indexOf(".settings-page .settings-actions {"), css.indexOf("}", css.indexOf(".settings-page .settings-actions {")));
  assert.match(actions, /border-top: 1px solid var\(--admin-border\);/);
  assert.doesNotMatch(actions, /box-shadow|background|backdrop-filter|border-radius/);
  assert.match(css, /\.settings-page \.settings-panel-head \{\n {2}margin-bottom: 1rem;/);
  assert.match(css, /\.settings-page \.settings-grid--business \{\n {2}grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(read("pages/AdminSettings/AdminSettings.jsx"), /<form className="settings-form" onSubmit=\{saveConfig\}>\n\s+<div className="settings-grid settings-grid--business">/);
});

test("Users table: the count is not cut off, one pager for one page, REEBS role tints (UI-16)", () => {
  const roles = read("pages/AdminRoles/AdminRoles.jsx");
  assert.match(roles, /<td className="admin-table-summary-cell is-count" colSpan=\{2\}>/);
  assert.match(roles, /\{table\.pagination\.pageCount > 1 && <TablePagination \{\.\.\.table\.pagination\} \/>\}/);
  assert.match(read("pages/Admin/Admin.jsx"), /\{pageCount > 1 && inventoryPagination\}/);
  assert.match(read("pages/AdminMaintenance/AdminMaintenance.jsx"), /\{pageCount > 1 && renderLogsPagination\(\)\}/);
  const css = read("styles/admin.css");
  const pill = (selector) => css.slice(css.indexOf(`${selector} {`), css.indexOf("}", css.indexOf(`${selector} {`)));
  assert.match(pill(".roles-page .pill.purple"), /color: #a8550f;/);
  assert.match(pill(".roles-page .pill.purple"), /background: rgba\(255, 153, 50, 0\.14\);/);
  assert.doesNotMatch(pill(".roles-page .pill"), /gradient/);
  // Owner ink on its 14% tint over white is the sidebar's measured 4.5:1 pair.
  const tint = "#" + [0xff, 0x99, 0x32].map((v) => Math.round(v * 0.14 + 255 * 0.86).toString(16).padStart(2, "0")).join("");
  assert.ok(contrast("#a8550f", tint) >= 4.5);
  assert.match(pill('[data-admin-theme="dark"] body.admin-theme .roles-page .roles-session-pill'), /color: #86efac;/);
});

test("icons: Water has its own mark, in-app links use a chevron, external links keep the external icon (UI-14)", () => {
  assert.match(read("icons/iconSet.js"), /export const faDroplet = Drop;/);
  const nav = read("config/adminNavigation.js");
  assert.equal((nav.match(/ {2}water: faDroplet,/g) || []).length, 2, "sidebar and bottom bar");
  const dashboard = read("pages/AdminDashboard/AdminDashboard.jsx");
  assert.match(dashboard, /item\.action && <PortalAction to=\{item\.action\.href\} action="open" icon=\{faChevronRight\}/);
  assert.match(dashboard, /href=\{WATER_APP_URL\} action="open" icon=\{faExternalLinkAlt\}/);
  assert.doesNotMatch(dashboard, /faArrowRight/);
  assert.match(read("pages/AdminDashboard/DashboardActivity.jsx"), /icon=\{faChevronRight\}/);
  assert.match(read("pages/AdminDashboard/DashboardSummaryCard.jsx"), /<AppIcon icon=\{faChevronRight\} size=\{20\} \/>/);
  assert.match(read("pages/AdminDashboard/AdminDashboard.css"), /\.reebs-dashboard-lower-grid \.reebs-dashboard-alert > a \{ grid-column: 3; justify-self: end; \}/);
});

test("dropdowns show a plain chevron at the edge, not the turned ArrowRight4 (UI-12)", () => {
  const css = read("styles/admin.css");
  assert.match(css, /body\.admin-theme \.ui-dropdown-field__caret svg \{\n {2}display: none;/);
  assert.match(css, /body\.admin-theme \.ui-dropdown-field__caret::before \{\n {2}content: "";/);
  assert.match(css, /body\.admin-theme \.ui-dropdown-field\.is-open \.ui-dropdown-field__caret::before \{\n {2}transform: translateY\(2px\) rotate\(225deg\);/);
  // Settings keeps the shared flex trigger, so the caret is not glued to the text.
  const settings = read("pages/AdminSettings/AdminSettings.css");
  assert.doesNotMatch(settings, /\.settings-select \.ui-dropdown-field__trigger \{\n {2}display: block;/);
  assert.doesNotMatch(settings, /\.settings-select \.ui-dropdown-field__shell,\n\.settings-select \.ui-dropdown-field__trigger \{/);
});

test("one page header: no eyebrows on v1 pages, one centred breadcrumb pill, no duplicate account chip (UI-09)", () => {
  for (const path of ["pages/AdminRoles/AdminRoles.jsx", "pages/AdminMaintenance/AdminMaintenance.jsx", "pages/AdminSettings/AdminSettings.jsx", "pages/Admin/Admin.jsx", "pages/AdminDashboard/AdminDashboard.jsx"]) {
    const page = read(path);
    const start = page.indexOf("<AdminPageHeader");
    assert.ok(start >= 0, `${path} uses AdminPageHeader`);
    assert.doesNotMatch(page.slice(start, start + 400), /eyebrow=/, `${path} has no header eyebrow`);
  }
  assert.doesNotMatch(read("pages/AdminRoles/AdminRoles.jsx"), /User management<\/p>/);
  const css = read("styles/admin.css");
  const crumb = css.slice(css.indexOf("\n.admin-breadcrumb {"), css.indexOf("\n.admin-breadcrumb ol {"));
  assert.match(crumb, /justify-self: center;/);
  assert.match(read("components/AdminBottomNav/AdminBottomNav.css"), /@media \(min-width: 1025px\) \{\n {2}\.reebs-quick-access-shell \{ display: none; \}/);
});
