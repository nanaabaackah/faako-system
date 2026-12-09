import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("collections remain inside Content rather than becoming top-level portal modules", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const start=app.indexOf("const navigation =");
  const navigation = app.slice(start,app.indexOf("  return (",start));
  for (const id of ["packages", "journal", "travel-tips", "travel-footprint"]) assert.doesNotMatch(navigation, new RegExp(`\\["${id}",`));
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  for (const id of ["packages", "journal", "travel-footprint"]) assert.ok(editor.includes(`"${id}"`));
  assert.doesNotMatch(editor, /initialPage === "travel-tips" \? "journal"/);
});

test("CMS exposes cancellation only for stale pending publications, without retrying cancelled history", () => {
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  assert.match(editor, /job\.status==='pending' && job\.can_cancel === true && canPublish/);
  assert.match(editor, /Cancel stale publication/);
  assert.match(editor, /publication-jobs\/\$\{job\.reference\}\/cancel/);
  assert.match(editor, /X-CSRF-Token/);
  assert.match(editor, /job\.last_error!=='cancelled_by_operator'/);
  assert.match(editor, /pushToast\(\{ tone: "success", title: "Publication cancelled", message: "Your saved drafts are unchanged\." \}\)/);
  assert.doesNotMatch(editor, /message: "Pending publication cancelled\. Your saved drafts are unchanged\."/);
});

test("primary publication includes every saved website draft and identifies the scope before confirmation", () => {
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  assert.match(editor, /Publish all saved website changes\?/);
  assert.match(editor, /item\.draft_revision_id && item\.draft_revision_id !== item\.published_revision_id/);
  assert.match(editor, /Included: \$\{scope\}/);
  assert.match(editor, /onClick=\{requestPublication\}/);
  assert.match(editor, /Previous page/);
  assert.match(editor, /Next page/);
  assert.match(editor, /Resume editing/);
  assert.equal((editor.match(/className="twe-cms-page-navigation"/g) || []).length, 1);
  assert.match(editor, /void saveAndSwitchPage/);
  assert.doesNotMatch(editor, /aria-label="Page image"/);
  assert.match(editor, /label="Jump to section"/);
  assert.match(editor, /const disclosure = region\.matches\("details"\)/);
  assert.match(editor, /disclosure\.open = true/);
});

test("CMS page flow follows the public website before supporting surfaces", async () => {
  const { websiteSectionOrder } = await import("../src/lib/websiteSections.js");
  assert.deepEqual(websiteSectionOrder, [
    "home",
    "packages",
    "services",
    "how-it-works",
    "journal",
    "about",
    "faqs",
    "contact",
    "travel-footprint",
    "privacy",
    "terms",
    "cookies",
    "footer",
    "navigation",
    "site-appearance",
  ]);
});

test("How It Works keeps independent editable four-stage examples", () => {
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  assert.match(editor, /Worked example stages/);
  assert.match(editor, /Example stage \{index \+ 1\}/);
  assert.match(editor, /label="Stage heading"/);
  assert.match(editor, /label="Stage description"/);
  assert.match(editor, /exampleSteps: \(flow\.exampleSteps/);
});

test("Services, Terms and navigation expose independent editing surfaces", () => {
  const website = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  const services = readFileSync(new URL("../src/components/ServicesEditor.jsx", import.meta.url), "utf8");
  const terms = readFileSync(new URL("../src/components/TermsEditor.jsx", import.meta.url), "utf8");
  const dashboard = readFileSync(new URL("../src/components/Dashboard.jsx", import.meta.url), "utf8");
  const enquiries = readFileSync(new URL("../src/components/Enquiries.jsx", import.meta.url), "utf8");
  assert.match(website, /<ServicesEditor entries={body.entries}/);
  assert.match(website, /<TermsEditor entries={body.entries}/);
  assert.match(services, /Service listing cards/);
  assert.match(services, /Individual service detail pages/);
  assert.match(terms, /Section A · Planning services/);
  assert.match(terms, /Section B · Package bookings/);
  assert.match(dashboard, /twe-kpi-link/);
  assert.match(enquiries, /enquiry-row-action/);
});

test("navigation has a separate editor while retaining the existing global record", () => {
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  assert.match(editor, /const contentPage = page === "navigation" \? "site-appearance" : page/);
  assert.match(editor, /data-cms-section="navigation"/);
  assert.match(editor, /fieldKeys=\{\['navPackages','navServices','navProcess','navJournal','navAbout','navCta'\]\}/);
  assert.doesNotMatch(editor, /page==='site-appearance'&&<form[^\n]*<EditorialFields/);
});

test("brand editor does not expose retired device mockups or duplicate footer imagery", async () => {
  const { sectionsForPage } = await import("../src/lib/pagePresentation.js");
  assert.deepEqual(sectionsForPage("site-appearance").map(section => section.id), ["brand"]);
  assert.equal(sectionsForPage("footer").flatMap(section => section.imageSlots || []).filter(id => id === "footer-background").length, 1);
  const editor = readFileSync(new URL("../src/components/WebsiteContent.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(editor, /data-cms-section="shared-imagery"/);
  assert.match(editor, /page !== "footer" && <fieldset[^\n]+data-cms-section="seo"/);
});
