import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildTicketGeometry } from "../src/travel-document/ticket-geometry.ts";

const source = path => readFileSync(new URL("../src/travel-document/" + path, import.meta.url), "utf8");
// The pack flight ticket: vertical, 344 x 448, stub 92, radius 16, 12 holes of 6, notch 5.
const geo = buildTicketGeometry(344, 448, 92, 16, 12, 6, 5, 0, true);
const holeArc = /A3\.00,3\.00/;
const onTearLine = path => path.match(/[\d.]+,356\.00/g) || [];

test("ticket outlines keep the perforation for the clip shapes", () => {
  for (const shape of [geo.body, geo.stub]) {
    assert.match(shape, /Z$/);
    assert.match(shape, holeArc);
  }
});

test("edge outlines leave the tear line see-through and keep the outer edge and notches", () => {
  for (const edge of [geo.bodyEdge, geo.stubEdge]) {
    assert.doesNotMatch(edge, /Z/);
    assert.doesNotMatch(edge, holeArc);
    assert.match(edge, /A5\.00,5\.00/, "notch arcs stay outlined");
    assert.match(edge, /A16\.00,16\.00/, "rounded corners stay outlined");
    // Only the two ends of the tear line touch it; nothing runs along it.
    assert.deepEqual(onTearLine(edge).sort(), ["339.00,356.00", "5.00,356.00"]);
  }
  assert.match(geo.bodyEdge, /^M339\.00,356\.00/);
  assert.match(geo.stubEdge, /^M5\.00,356\.00/);
});

test("horizontal tickets get the same open outlines", () => {
  const flat = buildTicketGeometry(460, 250, 150, 16, 12, 6, 5, 0, false);
  for (const edge of [flat.bodyEdge, flat.stubEdge]) {
    assert.doesNotMatch(edge, /Z|A3\.00,3\.00/);
    assert.deepEqual((edge.match(/310\.00,[\d.]+/g) || []).sort(), ["310.00,245.00", "310.00,5.00"]);
  }
});

test("flight tickets keep the gold outline but not on the tear line; other tickets are unchanged", () => {
  const tear = source("TearTicket.tsx"), flights = source("FlightTickets.tsx");
  assert.match(tear, /strokePerforation = true/);
  assert.match(tear, /strokePerforation \? geo\.body : geo\.bodyEdge/);
  assert.match(tear, /strokePerforation \? geo\.stub : geo\.stubEdge/);
  assert.match(flights, /borderColor="#d8b56a" strokePerforation=\{false\}/);
  assert.match(tear, /export \{ buildTicketGeometry \}/);
});
