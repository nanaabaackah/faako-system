import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { travelAccessUntil, travelDate, travelLocalDateTime, travelMoney } from "../src/travel-document/format.ts";

const source = path => readFileSync(new URL("../src/travel-document/" + path, import.meta.url), "utf8");

test("travel document formatting keeps calendar dates and entered flight offsets", () => {
  assert.match(travelMoney(12345, "GHS"), /123\.45/);
  assert.match(travelMoney(5000, "JPY"), /5,000/);
  assert.match(travelDate("2027-01-01"), /1 Jan 2027|Jan 1, 2027/);
  assert.match(travelLocalDateTime("2027-01-01T23:30:00+03:00"), /23:30 UTC\+03:00/);
  assert.match(travelAccessUntil("2027-01-28T00:00:00Z"), /27 January 2027|January 27, 2027/);
  assert.equal(travelAccessUntil("bad date"), "");
});

test("one view renders the client document and the staff preview", () => {
  const view = source("TravelDocumentView.tsx");
  assert.match(view, /renderPhotos: RenderPhotos/);
  assert.match(view, /renderDocumentAction\?: \(file: TravelDocumentFile\) => ReactNode/);
  // The view never fetches, stores or receives capabilities or media ids.
  assert.doesNotMatch(view, /fetch\(|localStorage|sessionStorage|mediaId|dangerouslySetInnerHTML/);
  // Booking references are rendered only when the API projection includes one,
  // which it does only for pack items staff marked "show to traveller".
  assert.doesNotMatch(view, /showBookingReference/);
  const css = source("travel-document.css");
  for (const layout of ["classic", "editorial", "immersive"]) assert.match(css, new RegExp(`data-layout="${layout}"`));
  assert.match(css, /\.tear-ticket\{/);
});

test("travel durations and nights come from the projected values", async () => {
  const { travelDuration, travelNights, travelWeekdayDate } = await import("../src/travel-document/format.ts");
  assert.equal(travelDuration("2027-01-01T09:00:00+01:00", "2027-01-01T15:30:00Z"), "7h 30m");
  assert.equal(travelDuration("2027-01-01T09:00:00Z", "2027-01-01T08:00:00Z"), "");
  assert.equal(travelNights("2027-01-01", "2027-01-05"), 4);
  assert.match(travelWeekdayDate("2027-01-01"), /Friday/);
});

test("dining price levels use the trip's currency sign without converting amounts", async () => {
  const { travelPriceLevel, travelPriceSymbol } = await import("../src/travel-document/format.ts");
  assert.equal(travelPriceSymbol("GHS"), "₵");
  assert.equal(travelPriceLevel(2, "GHS"), "₵₵");
  assert.equal(travelPriceLevel(3, "USD"), "$$$");
  assert.equal(travelPriceLevel(1, "EUR"), "€");
  assert.equal(travelPriceLevel(4, "GBP"), "££££");
  // No single-character sign: words, never a repeated code such as "KESKES".
  assert.equal(travelPriceLevel(2, "KES"), "Price 2 of 4");
  assert.equal(travelPriceLevel(2, "CHF"), "Price 2 of 4");
  assert.equal(travelPriceSymbol("bad"), null);
  assert.equal(travelPriceSymbol(undefined), null);
  for (const file of ["TravelDocumentView.tsx", "pdf.ts"]) assert.doesNotMatch(source(file), /"₵"/, file + " has no fixed cedi sign");
});

test("Quick Access cards open their sections and the themes differ in composition", () => {
  const view = source("TravelDocumentView.tsx");
  // Each card is one button that opens the first matching section; phone
  // numbers inside stay separate tap-to-call links.
  assert.match(view, /function QuickCards/);
  assert.match(view, /<button type="button" onClick=\{\(\) => focusTarget\(card\.target as string\)\}/);
  for (const icon of ["Airplane", "Building", "Location", "Car", "Call"]) assert.match(view, new RegExp(`icon: "${icon}"`));
  assert.match(view, /phoneHref\(item\.value\)/);
  // Days at a glance open the day; smooth scrolling honours reduced motion.
  assert.match(view, /focusTarget\(id\)/);
  assert.match(view, /prefers-reduced-motion: reduce/);
  const css = source("travel-document.css");
  assert.match(css, /\.private-pack__quick-card h3 button::after\{content:"";position:absolute;inset:0/);
  for (const theme of ["classic", "editorial", "immersive"]) assert.match(css, new RegExp(`data-document-layout="${theme}"\\] `));
  assert.match(css, /counter\(doc-section,decimal-leading-zero\)/);
  assert.match(css, /container:travel-document\/inline-size/);
  // Card motion stops for reduced-motion users; flight tickets keep their own rules.
  assert.match(css, /prefers-reduced-motion:reduce\)\{\s*:is\(\.private-pack__quick-grid/);
  assert.match(css, /\.private-pack__flight-track\{display:flex/);
  // No one-sided coloured borders on cards.
  assert.doesNotMatch(css, /border-(left|right):\s*\d+px solid var\(--brand-gold\)/);
});

test("the PDF contents fits one page for a standard pack", async () => {
  const { contentsLayout } = await import("../src/travel-document/pdf.ts");
  assert.deepEqual(contentsLayout(22, true).pages, 1);
  assert.equal(contentsLayout(22, true).columns, 2);
  assert.equal(contentsLayout(12, false).columns, 1);
  assert.equal(contentsLayout(26, false).columns, 1);
  assert.equal(contentsLayout(90, true).pages, 3);
});
