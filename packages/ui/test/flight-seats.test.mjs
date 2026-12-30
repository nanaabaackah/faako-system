import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flightSeatFact, flightSeats } from "../src/travel-document/flights.ts";

test("group flights list every filled seat; older flights keep their single seat", () => {
  assert.deepEqual(flightSeats({ seats: [" 12A ", "", "12B"] }), ["12A", "12B"]);
  assert.deepEqual(flightSeats({ seat: " 14C " }), ["14C"]);
  assert.deepEqual(flightSeats({ seat: "Old", seats: ["12A"] }), ["12A"]);
  assert.deepEqual(flightSeats({ seats: ["", " "] }), []);
  assert.deepEqual(flightSeats({}), []);
});

test("the seat fact reads Seat for one and Seats for several", () => {
  assert.deepEqual(flightSeatFact({ seat: "14C" }), ["Seat", "14C"]);
  assert.deepEqual(flightSeatFact({ seats: ["12A", "12B", "12C"] }), ["Seats", "12A, 12B, 12C"]);
  assert.deepEqual(flightSeatFact({ seats: [""] }), ["Seat", undefined], "an empty seat list shows nothing");
});

test("the web document and the PDF both use the shared seat fact", () => {
  for (const file of ["TravelDocumentView.tsx", "pdf.ts"]) {
    const source = readFileSync(new URL("../src/travel-document/" + file, import.meta.url), "utf8");
    assert.match(source, /\["Stops", flight\.stops\], flightSeatFact\(flight\),/, file);
    assert.doesNotMatch(source, /\["Seat", flight\.seat\]/, file);
  }
});
