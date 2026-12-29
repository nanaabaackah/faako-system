import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const home = read("../src/components/PublishedHome.astro");
const services = read("../src/components/HomeServices.astro");
const process = read("../src/components/JourneyProcess.astro");
const tips = read("../src/components/TravelTips.astro");
const css = read("../src/styles/components/home-option-a.css");
const stepper = read("../src/components/HomeJourneyStepper.jsx");
const packageTicket = read("../src/components/PackageTicketCard.jsx");
const ticketSkin = read("../src/styles/components/package-ticket.css");
const reactBitsTilt = read("../src/components/reactbits/TiltedCard.jsx");
const stepperSkin = read("../src/styles/components/home-journey-stepper.css");
const reactBits = read("../src/components/reactbits/Stepper.jsx");
const globalCSS = read("../src/styles/global.css");
const controlsCSS = read("../src/styles/components/public-controls.css");
const navigationCSS = read("../src/styles/components/scroll-navigation.css");

test("Option A changes four editorial homepage sections only", () => {
  assert.match(home, /journey-introduction--option-a/);
  assert.match(services, /home-services--option-a/);
  assert.match(process, /"journey-process--option-a": !page/);
  assert.match(tips, /"travel-tips--option-a": homepage/);
  assert.match(home, /import "\.\.\/styles\/components\/home-option-a\.css";/);

  const activeCSS = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(activeCSS, /\.cream-footprint|\.footprint-totals|\.travel-footprint|\.site-header|\.cinematic-hero|\.featured-journeys|\.closing-cta|\.twe-public-footer/);
  assert.doesNotMatch(css, /\.eyebrow|text-transform:\s*uppercase/);
});

test("protected hero, packages, footprint and closing CTA are preserved", () => {
  assert.match(home, /<CinematicHero heading=\{content\.heading\} body=\{content\.body\} image=\{content\.image\} placement=\{content\.imagePlacements\?\.hero\} \/>/);
  assert.match(home, /\{packages\?\.packages\?\.length > 0 && \([\s\S]*?<AnimatedContent[\s\S]*?<FeaturedJourneys items=\{packages\.packages\} \/>[\s\S]*?<\/AnimatedContent>[\s\S]*?\)\}/);
  assert.match(home, /<section id="our-world" class="cream-footprint">[\s\S]*?<TravelFootprint heading=\{footprint\?\.heading\} description=\{footprint\?\.body\}>/);
  assert.match(home, /footprint\.entries\.map/);
  assert.match(home, /<ClosingCta enquiryAvailable=\{Boolean\(contact\)\} \/>/);
  assert.ok(home.indexOf("<TravelFootprint") < home.indexOf("<TravelTips"), "Footprint stays before tips");
  assert.equal((home.match(/<TravelFootprint/g) || []).length, 1);
});

test("About uses the approved story content and available media, without new claims", () => {
  assert.match(home, /<h2>\{about\.heading\}<\/h2>/);
  assert.match(home, /<RichText value=\{about\.body\}\/>/);
  assert.match(home, /<EditorialPhoto[\s\S]*?image=\{about\.image\}/);
  assert.match(home, /\{about\.image && \(/);
  assert.ok(home.includes('<ContentLink href="/about">{siteCopy("home").aboutCta}</ContentLink>'));
});

test("services keep published labels, prices, currency formatting and direct links", () => {
  assert.match(services, /entries\.map\(\(entry\) =>/);
  assert.match(services, /serviceSlug\(entry\.heading\)/);
  assert.match(services, /<MoneyText text=\{price\}/);
  assert.match(services, /<p class="home-services__summary">\{summary\}<\/p>/);
  assert.match(services, /<CurrencyAttribution \/>/);
  assert.match(services, /<ul class="home-services__list">/);
  assert.doesNotMatch(services, /home-services__number|padStart\(2/);
  assert.match(css, /\.home-services--option-a \.home-services__list[\s\S]*?grid-template-columns: repeat\(2/);
});

test("process preserves the existing Stepper for both approved homepage routes", () => {
  assert.match(process, /const homepageFlows: Props\["content"\]\["processFlows"\] = withUpdatedPackageFlow\(content\.processFlows\)/);
  assert.match(process, /<HomeJourneyStepper flows=\{readyFlows\} client:visible/);
  assert.match(process, /"planning-process": page/);
  assert.match(process, /<noscript>[\s\S]*?journey-process__fallback/);
  assert.match(stepper, /label: "Packages"/);
  assert.match(stepper, /label: "Personal Planning"/);
  assert.match(stepper, /flows\[journey\.value\]\.steps\.map/);
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});

test("travel tips use approved articles and original non-homepage behavior", () => {
  assert.ok(tips.includes("const items = homepage ? ordered.slice(0, 3) : tips;"));
  assert.match(tips, /homeTipOrder/);
  assert.ok(tips.includes('siteCopy("home").tipsCta'));
  assert.match(tips, /"travel-tips--option-a": homepage/);
  assert.ok(tips.includes("href={`/journal/${tip.slug}`}"));
  assert.match(tips, /\{tip\.excerpt\}/);
  assert.match(css, /\.travel-tips--option-a \.travel-tips__grid[\s\S]*?minmax\(0, 1\.6fr\) minmax\(250px, 0\.8fr\)/);
  assert.match(css, /\.travel-tips__featured[\s\S]*?grid-row: 1 \/ span 2/);
  assert.match(css, /font-family: var\(--font-journal\) !important/);
});

test("responsive cards and editorial layouts retain single-column mobile reflow", () => {
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.match(css, /\.journey-introduction--option-a \.journey-introduction__inner/);
  assert.match(css, /\.home-services--option-a \.home-services__list/);
  assert.match(css, /\.travel-tips--option-a \.travel-tips__grid/);
});

test("React Bits stepper uses original CMS copy, accessible controls and TWE styling", () => {
  assert.match(stepper, /import Stepper, \{ Step \} from "\.\/reactbits\/Stepper\.jsx"/);
  assert.match(stepper, /flows\[journey\.value\]\.steps\.map\(\(entry, index\) =>/);
  assert.match(stepper, /accentColor="#010c33"/);
  assert.match(stepper, /frame=\{false\}/);
  assert.match(stepper, /theme="light"/);
  assert.match(stepper, /href="#plan"/);
  assert.match(stepperSkin, /--twe-radius-button/);
  assert.match(stepperSkin, /--font-display/);
  assert.match(reactBits, /@hugeicons\/react/);
  assert.match(reactBits, /@hugeicons\/core-free-icons/);
});
test("all public controls and surface families use compact, shared radius tokens", () => {
  assert.match(globalCSS, /--twe-radius-button: 6px/);
  assert.match(globalCSS, /--twe-radius-card: 8px/);
  assert.match(globalCSS, /--twe-radius-control: 6px/);
  assert.match(controlsCSS, /border-radius: var\(--twe-radius-control\)/);
  assert.match(navigationCSS, /border-radius: var\(--twe-radius-nav\)/);
  assert.doesNotMatch(css, /home-services__number/);
});

test("home services use unnumbered ordinary cards with native links and approved copy", () => {
  assert.match(services, /<h3><ContentLink href=\{`\/services\/\$\{entry.serviceSlug \|\| serviceSlug\(entry.heading\)\}`\}>\{title\}<\/ContentLink><\/h3>/);
  assert.match(services, /<MoneyText text=\{price\}/);
  assert.match(services, /class="home-services__summary"/);
  assert.doesNotMatch(services, /<ServiceTicketCard|<PackageTicketCard|tilted-card|home-services__number/);
  assert.doesNotMatch(css, /twe-service-ticket|\.tilted-card__body/);
});

test("package tickets reuse the React Bits ticket with visible headings, currency and icons", () => {
  const featured = read("../src/components/FeaturedJourneys.astro");
  const listing = read("../src/components/PackageListing.astro");
  for (const component of [featured, listing]) {
    assert.match(component, /<PackageTicketCard[\s\S]*?client:load/);
    assert.match(component, /imageSrc=\{photo\?\.src\}/);
    assert.match(component, /mobileImageSrcSet=\{/);
    assert.match(component, /price=\{packageStartingPrice\(item\)\}/);
  }
  assert.match(packageTicket, /import TiltedCard, \{ TiltedCardLayer \} from "\.\/reactbits\/TiltedCard\.jsx"/);
  assert.match(packageTicket, /moneySegments\(text\)/);
  assert.match(packageTicket, /data-twe-money=\{segment.minor\}/);
  assert.match(packageTicket, /backContent=\{/);
  assert.match(packageTicket, /rotateAmplitude=\{9\}/);
  assert.match(packageTicket, /radius=\{12\}/);
  assert.match(packageTicket, /flipped=\{flipped\}/);
  assert.match(packageTicket, /<Heading><a href=\{href\}>\{title\}<\/a><\/Heading>/);
  assert.match(packageTicket, /import \{ ArrowRight4, IconsaxIcon \} from "@faako\/ui"/);
  assert.match(packageTicket, /<IconsaxIcon name="ArrowLeft4"/);
  assert.doesNotMatch(ticketSkin, /\.twe-ticket__flip--back svg[^}]*rotate/);
  assert.match(packageTicket, /aria-label=\{`Explore \$\{title\} package`\}/);
  assert.match(packageTicket, /<span>View package<\/span>/);
  assert.doesNotMatch(packageTicket, /Your planning pass|Your journey, your way|↗|twe-ticket__label/);
  assert.match(ticketSkin, /twe-ticket__barcode/);
  assert.match(ticketSkin, /-webkit-mask: none/);
  assert.match(ticketSkin, /background-color: var\(--brand-navy\)/);
  assert.doesNotMatch(ticketSkin, /background-color: var\(--brand-cream\)/);
  assert.match(ticketSkin, /backdrop-filter: blur\(20px\) saturate\(115%\)/);
  assert.match(ticketSkin, /--tc-rim-color: var\(--twe-ticket-glass-border\)/);
  assert.match(ticketSkin, /--twe-ticket-radius: 12px/);
  assert.match(ticketSkin, /--twe-ticket-cutout: var\(--brand-canvas, #fff\)/);
  assert.match(ticketSkin, /box-shadow: 0 0 0 1px rgb\(1 12 51 \/ 16%\)/);
  assert.match(ticketSkin, /\.twe-ticket--front \.twe-ticket__stub\s*\{[\s\S]*?border-radius: 0 var\(--twe-ticket-radius\) var\(--twe-ticket-radius\) 0;/);
  assert.match(ticketSkin, /twe-package-ticket/);
  assert.match(reactBitsTilt, /const TiltedCard =/);
});

test("package ticket image follows the rounded corners without masking the 3-D face", () => {
  // Safari ignores the face's rounded overflow for the composited parallax
  // image, so the image wrapper carries its own rounded clip.
  const rule = /\.twe-package-ticket \.tilted-card__front > picture\s*\{([\s\S]*?)\}/.exec(ticketSkin)?.[1] || "";
  assert.match(rule, /position: absolute;/);
  assert.match(rule, /inset: 0;/);
  assert.match(rule, /overflow: hidden;/);
  assert.match(rule, /border-radius: var\(--twe-ticket-radius\);/);
  assert.match(rule, /clip-path: inset\(0 round var\(--twe-ticket-radius\)\);/);
  assert.doesNotMatch(rule, /mask/);
  // The faces themselves stay unmasked (Safari can hide a masked 3-D face).
  const faceRules = [...ticketSkin.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(",").some(selector => /\.tilted-card__(front|back|face)\s*$/.test(selector.trim())));
  assert.ok(faceRules.length > 0);
  for (const [, , body] of faceRules) {
    assert.doesNotMatch(body, /clip-path/);
    for (const [, value] of body.matchAll(/(?:^|[;\s])(?:-webkit-)?mask:\s*([^;]+)/g)) assert.equal(value.trim(), "none");
  }
  // Image size, responsive sources and decorative alt text are unchanged.
  assert.match(reactBitsTilt, /srcSet=\{imageSrcSet\}/);
  assert.match(reactBitsTilt, /width: `calc\(100% \+ \$\{bleed \* 2\}px\)`/);
  assert.match(packageTicket, /altText=""/);
});
