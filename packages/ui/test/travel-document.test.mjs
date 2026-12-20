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
  assert.doesNotMatch(view, /fetch\(|localStorage|sessionStorage|mediaId|dangerouslySetInnerHTML|bookingReference/);
  const css = source("travel-document.css");
  for (const layout of ["classic", "editorial", "immersive"]) assert.match(css, new RegExp(`data-layout="${layout}"`));
  assert.match(css, /\.tear-ticket\{/);
});
