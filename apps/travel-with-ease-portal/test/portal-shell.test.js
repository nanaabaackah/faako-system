import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPortalModules, portalGroupFor, portalGroupLabels } from "../src/lib/portalModules.js";
test("module groups contain only existing permitted destinations", () => {
  const navigation = [["overview","Overview"],["settings","Account"],["content","Content"],["appearance","Appearance"],["forms","Enquiry forms"],["media","Media"]];
  const modules = getPortalModules(navigation);
  assert.deepEqual(modules.map(m=>m.id), ["overview","enquiries","content","appearance","media"]);
  assert.deepEqual(modules.find(m=>m.id==="enquiries").children.map(c=>c.id), ["forms"]);
  assert.deepEqual(modules.find(m=>m.id==="content").children.map(c=>c.page), ["home","packages","services","how-it-works","journal","about","faqs","contact","travel-footprint","privacy","terms","cookies","footer","navigation"]);
  assert.deepEqual(modules.find(m=>m.id==="appearance").children.map(c=>c.id), ["appearance"]);
  assert.ok(!getPortalModules([["overview","Overview"]]).some(m=>["content","appearance"].includes(m.id)));
  assert.deepEqual(getPortalModules([["overview","Overview"],["settings","Account"]]).map(m=>m.id), ["overview"]);
});
test("the menu is grouped into Travel Management, Website Management and Administration", () => {
  assert.deepEqual(Object.values(portalGroupLabels), ["Travel Management", "Website Management", "Administration"]);
  const all = [["overview","Overview"],["enquiries","Enquiries"],["forms","Forms"],["questionnaire","Q"],["plans","P"],["packs","T"],["content","C"],["appearance","A"],["media","M"],["templates","E"],["staff","S"],["activity","A"],["system","S"]];
  const groups = getPortalModules(all).map(module => module.group + ":" + module.id);
  assert.deepEqual(groups, ["travel:overview","travel:enquiries","travel:travel-plans","website:content","website:appearance","website:media","website:communications","administration:staff","administration:activity","administration:system"]);
  // Groups never grant access: an Editor without staff or system rights sees no Administration entries.
  assert.ok(!getPortalModules(all.slice(0, 10)).some(module => module.group === "administration"));
  for (const id of ["plans","packs","questionnaire"]) assert.equal(portalGroupFor(id), "travel");
  for (const id of ["content","appearance","media","templates"]) assert.equal(portalGroupFor(id), "website");
  assert.equal(portalGroupFor("settings"), null);
  const navigation = readFileSync(new URL("../src/components/PortalNavigation.jsx", import.meta.url), "utf8");
  assert.match(navigation, /groupLabels=\{portalGroupLabels\}/);
});
test("portal shell uses shared primitives and site-matched font definitions without relaxing browser CSP", () => {
  const source = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(source("../src/components/PortalNavigation.jsx"), /<ErpNavSidebar/);
  assert.match(source("../src/App.jsx"), /<ErpShellTopbar/);
  assert.match(source("../src/App.jsx"), /dailyRefreshHourUtc=\{2\}/);
  const css = source("../src/styles/typography.css");
  for (const family of ["Poiret One", "Quicksand", "Inter"]) assert.ok(css.includes(family));
  assert.doesNotMatch(css, /Montserrat|https?:\/\//);
  assert.match(source("../public/_headers"), /font-src 'self' data:/);
});
test("portal spacing does not apply legacy label margins to shared fields", () => {
  const css = readFileSync(new URL("../src/styles/global.css", import.meta.url), "utf8");
  assert.match(css, /\.content-editor label:not\(\.ui-field\)/);
  assert.doesNotMatch(css, /\.content-editor label\s*\{/);
  for (const token of ["--twe-space-section", "--twe-space-grid"]) assert.ok(css.includes(token));
});
test("global search is predictive, grouped and uses server-authoritative results", () => {
  const source = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const search = source("../src/components/PortalSearch.jsx");
  assert.match(search, /Search records, pages and settings/);
  assert.match(search, /\/api\/agent\/search\?q=/);
  assert.match(search, /const groups = \["Pages", "Records", "Settings"\]/);
  assert.match(search, /sessionStorage/);
  assert.doesNotMatch(search, /permissions\.includes/);
});

test("mobile content navigation shares the active desktop editor and retains dirty navigation", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const nav = readFileSync(new URL("../src/components/PortalNavigation.jsx", import.meta.url), "utf8");
  assert.equal((app.match(/<WebsiteContent\b/g) || []).length, 1);
  assert.match(app, /twe-mobile-content-tabs/);
  assert.match(app, /onPageChange=\{contentPageChanged\}/);
  assert.match(app, /navigate\("appearance"\)/);
  assert.match(nav, /contentPage === child.page/);
});

test("a section that fails to load offers a reload instead of blanking the workspace", () => {
  const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  assert.match(read("App.jsx"), /<LoadBoundary resetKey=\{`\$\{section\}-\$\{navigationRevision\}`\}><Suspense/);
  const boundary = read("components/LoadBoundary.jsx");
  assert.match(boundary, /getDerivedStateFromError/);
  assert.match(boundary, /onClick=\{\(\) => window\.location\.reload\(\)\}/);
});
