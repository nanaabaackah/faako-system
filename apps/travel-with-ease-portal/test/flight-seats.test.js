import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_FLIGHT_SEATS, seatBoxes, seatLabel } from "../src/lib/flightSeats.js";

const source = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("a group flight starts with one seat box per traveller", () => {
  assert.deepEqual(seatBoxes({}, 4), ["", "", "", ""]);
  assert.deepEqual(seatBoxes({ seats: ["12A", "12B"] }, 3), ["12A", "12B", ""]);
  // Extra seats added beyond the travellers stay.
  assert.deepEqual(seatBoxes({ seats: ["1", "2", "3", "4", "5"] }, 3), ["1", "2", "3", "4", "5"]);
});

test("an older flight's single seat becomes the first box", () => {
  assert.deepEqual(seatBoxes({ seat: " Window, row 12 " }, 3), ["Window, row 12", "", ""]);
  assert.deepEqual(seatBoxes({ seat: "Old", seats: ["12A"] }, 1), ["12A"], "saved seats win over the older field");
});

test("seat boxes use participant names, then numbered travellers", () => {
  assert.equal(seatLabel(["Ama Demo", "Kofi Demo"], 0), "Ama Demo seat");
  assert.equal(seatLabel(["Ama Demo"], 2), "Traveller 3 seat");
  assert.equal(seatLabel([], 0), "Traveller 1 seat");
});

test("the flights editor adds and removes seats safely for group packs only", () => {
  const editor = source("components/TravelPlanSectionEditor.jsx");
  const builder = source("components/TravelPlanBuilder.jsx");
  const api = readFileSync(new URL("../../travel-with-ease-api/src/travel-plans/schema.js", import.meta.url), "utf8");
  assert.equal(Number(/export const MAX_FLIGHT_SEATS = (\d+);/.exec(api)[1]), MAX_FLIGHT_SEATS, "CMS and API agree on the limit");
  assert.match(editor, />Add seat<\/Button>/);
  assert.match(editor, />Remove seat<\/Button>/);
  assert.match(editor, /disabled=\{seats\.length <= minimum\}/, "remove stops at the number of travellers");
  assert.match(editor, /disabled=\{seats\.length >= MAX_FLIGHT_SEATS\}/);
  assert.match(editor, /seats\.at\(-1\)\?\.trim\(\) \? setConfirm\(true\) : removeLast\(\)/, "a filled seat asks before it is removed");
  assert.match(editor, /<ERPConfirmDialog open=\{confirm\} title="Remove this seat\?"/);
  assert.match(editor, /save = next => update\(\{ \.\.\.item, seat: undefined, seats: next \}\)/);
  // Non-group packs keep the single Seat field.
  assert.match(editor, /\.\.\.\(group\?\[\]:\[\["seat","Seat",80\]\]\)/);
  assert.match(builder, /record\.stage==="pack"&&record\.group_trip\?/);
  assert.match(builder, /Math\.max\(groupTravellers\.length,body\.trip\.travellerCount\|\|0,1\)/);
});
