import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editorialValues } from "../../travel-with-ease-api/src/content/editorial-fields.js";
import approved from "../content/approved-public-release.json" with { type: "json" };

const source = file => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("published package cards retain native links to generated detail routes", () => {
  const listing = source("components/PackageListing.astro");
  const detailRoute = source("pages/packages/[slug].astro");
  const home = source("components/FeaturedJourneys.astro");
  assert.match(listing, /href=\{`\$\{prefix\}\/\$\{item.slug\}`\}/);
  assert.match(home, /href=\{`\/packages\/\$\{item.slug\}`\}/);
  for (const component of [listing, home]) {
    assert.match(component, /<PackageTicketCard[\s\S]*?client:load/);
    assert.match(component, /imageSrcSet=\{/);
    assert.match(component, /mobileImageSrcSet=\{/);
  }
  const ticket = source("components/PackageTicketCard.jsx");
  assert.match(ticket, /<Heading><a href=\{href\}>\{title\}<\/a><\/Heading>/);
  assert.match(ticket, /aria-label=\{`Explore \$\{title\} package`\}/);
  assert.match(ticket, /moneySegments\(text\)/);
  assert.match(ticket, /backContent=\{/);
  assert.match(ticket, /onPointerEnter/);
  assert.match(ticket, /event\.pointerType === "mouse"/);
  assert.match(detailRoute, /getStaticPaths/);
  assert.match(detailRoute, /params: \{ slug: item.slug \}/);
  for (const item of approved.pages.packages.packages) {
    assert.ok(item.overview);
    assert.ok(item.inclusions.length);
    assert.ok(item.exclusions.length);
    assert.match(item.slug, /^[a-z0-9-]+$/);
  }
});

test("package details expose the published facts, price tiers, inclusions and conditional itinerary", () => {
  const detail = source("components/PackageDetail.astro");
  for (const id of ["package-overview", "package-inclusions", "package-itinerary"]) {
    assert.ok(detail.includes(`id="${id}"`));
    assert.ok(detail.includes(`href="#${id}"`));
  }
  assert.match(source("components/PackagePrices.astro"), /id="package-pricing"/);
  assert.match(detail, /<PackagePrices item=\{item\}/);
  assert.match(detail, /item\.itinerary\?\.length/);
  assert.match(detail, /item\.exclusions/);
  assert.match(detail, /Enquiring does not confirm a booking/);
});

test("updated how-it-works separates package and bespoke planning flows with approved terms", () => {
  const process = source("components/JourneyProcess.astro");
  const tabs = source("components/HowItWorksTabs.astro");
  const content = approved.pages["how-it-works"];
  assert.match(process, /<HowItWorksTabs flows=\{homepageFlows\} mode="steps"/);
  assert.match(process, /planning-process__details editorial-wrap/);
  assert.match(process, /<section class="planning-process__details[\s\S]*?<HowItWorksTabs flows=\{homepageFlows\} mode="examples"/);
  assert.match(tabs, /mode === "steps"/);
  assert.match(tabs, /data-example-panel=\{flow\}/);
  assert.match(tabs, /class="planning-example"/);
  assert.match(tabs, /<ol class="planning-example__steps">/);
  assert.match(tabs, /exampleSteps\(flow\)\.map/);
  assert.match(tabs, /document\.querySelectorAll<HTMLElement>\("\[data-example-panel\]"\)/);
  assert.equal(content.processFlows.package.exampleSteps.length, 4);
  assert.equal(content.processFlows.planning.exampleSteps.length, 4);
  assert.match(process, /<HomeJourneyStepper[\s\S]*?client:visible/);
  assert.match(process, /<noscript>[\s\S]*?journey-process__fallback/);
  assert.match(tabs, /role="tablist"/);
  assert.match(tabs, /role="tabpanel"/);
  assert.match(tabs, /data-flow-tab="planning"/);
  assert.match(tabs, /ArrowLeft/);
  assert.match(tabs, /ArrowRight/);
  assert.match(tabs, /"\/terms#package-terms"/);
  assert.match(tabs, /"\/terms#planning-terms"/);
  assert.match(tabs, /publishedPage\(copy\.packageExamplePath\.slice\(1\)\) && <ContentLink href=\{copy\.packageExamplePath\}/);
  assert.match(tabs, /publishedPage\(copy\.readinessPath\.slice\(1\)\) && <ContentLink href=\{copy\.readinessPath\}/);
  const defaults = editorialValues("how-it-works");
  assert.equal(defaults.packageExamplePath,"/packages/nairobi");
  assert.equal(defaults.readinessPath,"/services/travel-readiness-session");
  assert.equal(editorialValues("how-it-works",{packageExamplePath:"/packages/zanzibar"}).packageExamplePath,"/packages/zanzibar");
  assert.deepEqual(Object.keys(content.processFlows).sort(), ["package", "planning"]);
  assert.equal(content.processFlows.package.steps.length, 5);
  assert.equal(content.processFlows.planning.steps.length, 4);
  assert.equal(content.processFlows.package.steps[4].heading, "Travel with your pack");
  assert.equal(content.processFlows.package.steps[4].text, "You receive your travel pack with all your confirmed bookings, and we walk you through it on WhatsApp before you go.");
  assert.equal(content.body, "A clear plan, a live quote and no bookings until your funds have cleared.");
  const packageText = JSON.stringify(content.processFlows.package);
  const planningText = JSON.stringify(content.processFlows.planning);
  assert.match(packageText, /14 days/);
  assert.match(packageText, /GHS 5,000/);
  assert.match(packageText, /45 to 70 days/);
  assert.match(packageText, /Nairobi/);
  assert.doesNotMatch(packageText, /approximate total budget|planning fee/i);
  assert.match(planningText, /50%/);
  assert.match(planningText, /60%/);
  assert.match(planningText, /Travel Fund Request/);
  assert.match(planningText, /Italy/);
  assert.doesNotMatch(process + tabs, /Package deposit terms do not automatically apply|approximate total budget/i);
  assert.match(source("components/PublishedContent.astro"), /legalSections\(content, terms\)/);
  const terms = source("lib/legal-content.js");
  assert.match(terms, /"planning-terms"/);
  assert.match(terms, /"package-terms"/);
});

test("short enquiry preserves catalogue context while the private page owns the versioned questionnaire", () => {
  const enquiry = source("components/EnquiryForm.jsx");
  const wizard = source("components/EnquiryWizard.jsx");
  assert.match(enquiry, /resolveEntry\(catalogue\)/);
  assert.match(enquiry, /packageSlug/);
  assert.match(enquiry, /serviceSlug/);
  assert.match(wizard, /QUESTIONNAIRE_VERSION/);
  assert.match(wizard, /applicableQuestionIds/);
  assert.match(wizard, /continuation\/context/);
  assert.match(wizard, /continuation\/complete/);
  assert.doesNotMatch(enquiry + wizard, /localStorage|sessionStorage/);
});

test("approved package itineraries reveal on page scroll and remain server-rendered", () => {
  const detail = source("components/PackageDetail.astro");
  const island = source("components/PackageItinerary.jsx");
  const style = source("styles/components/package-itinerary-interactive.css");
  assert.match(detail, /<PackageItinerary[\s\S]*?client:visible/);
  assert.match(detail, /\.sort\(\(a, b\) => a\.day - b\.day\)/);
  assert.doesNotMatch(detail, /<Accordion/);
  assert.match(island, /<ol[^>]*role="list"/);
  assert.match(island, /<li[^>]*role="listitem"/);
  assert.match(island, /<RichText value=\{day\.text\}/);
  assert.match(island, /new IntersectionObserver/);
  assert.match(island, /root: null/);
  assert.match(island, /toggleAttribute\("data-revealed", entry\.isIntersecting\)/);
  assert.match(island, /observer\?\.disconnect\(\)/);
  assert.match(island, /prefers-reduced-motion: reduce/);
  assert.match(style, /transition: opacity 760ms [^\n]*, transform 760ms/);
  assert.match(style, /data-connected.*route::after/);
  assert.match(style, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(island + style, /AnimatedList|max-height:|overflow-y: auto|display: none|visibility: hidden/);
  assert.equal(approved.pages.packages.packages.find(item => item.slug === "zanzibar").itinerary.length, 6);
  assert.equal(approved.pages.packages.packages.find(item => item.slug === "nairobi").itinerary.length, 4);
});

test("existing approved package photographs use Masonry without drag, with native link fallback", () => {
  const detail = source("components/PackageDetail.astro");
  const gallery = source("components/PackageMasonryGallery.astro");
  const masonry = source("components/PackageMasonry.jsx");
  const style = source("styles/components/package-masonry.css");
  assert.match(detail, /<PackageMasonryGallery images=\{item\.gallery \|\| \[\]\} \/>/);
  assert.match(gallery, /<PackageMasonry[\s\S]*?client:visible/);
  assert.match(gallery, /twe-package-gallery__fallback/);
  assert.match(gallery, /href=\{image\.src\}/);
  assert.match(gallery, /alt=\{image\.alt\}/);
  assert.match(masonry, /import Masonry from "\.\/reactbits\/Masonry\.jsx"/);
  assert.match(masonry, /draggable=\{false\}/);
  assert.match(masonry, /hoverEffect="none"/);
  assert.match(masonry, /lightbox/);
  assert.match(style, /astro-island\[ssr\] \{ display: block; min-height: 1px; \}/);
  assert.ok(approved.pages.packages.packages.some(item => item.gallery?.length > 0));
});
