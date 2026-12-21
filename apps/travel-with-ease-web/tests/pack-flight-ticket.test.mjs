import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("final pack flight tickets are vertical with a reversible decorative stub",()=>{
  const pkg=path=>readFileSync(new URL("../../../packages/ui/"+path,import.meta.url),"utf8");
  const view=pkg("src/travel-document/TravelDocumentView.tsx");
  const flight=view.slice(view.indexOf("export function TravelFlightTicket"),view.indexOf("function FlightDetails"));
  // The ticket and its stub never carry the booking reference; when staff show
  // one it appears in the details listed below the ticket.
  assert.match(view.slice(view.indexOf("function FlightDetails"),view.indexOf("function StayCard")),/"Booking reference", flight.bookingReference/);
  assert.match(flight,/orientation="vertical"/);
  assert.match(flight,/torn=\{torn\}/);
  assert.match(flight,/setTorn\(false\)/);
  assert.match(flight,/flight\.departure\.location/);
  assert.match(flight,/flight\.arrival\.location/);
  assert.doesNotMatch(flight,/bookingReference|localStorage|fetch\(/);
  assert.match(view,/case "flights": return isPack/);
  assert.match(pkg("src/travel-document/TearTicket.tsx"),/from "motion\/react"/);
  assert.equal(JSON.parse(pkg("package.json")).dependencies.motion,"14.14.0");
});
