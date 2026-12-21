import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("pack flight tickets are vertical, share one row and cannot be restored",()=>{
  const pkg=path=>readFileSync(new URL("../../../packages/ui/"+path,import.meta.url),"utf8");
  const view=pkg("src/travel-document/TravelDocumentView.tsx");
  const tickets=pkg("src/travel-document/FlightTickets.tsx");
  const flight=tickets.slice(tickets.indexOf("export function TravelFlightTicket"),tickets.indexOf("export function FlightTicketRow"));
  // The ticket and its stub never carry the booking reference; when staff show
  // one it appears in the details listed below the ticket.
  assert.match(view.slice(view.indexOf("function FlightDetails"),view.indexOf("function StayCard")),/"Booking reference", flight.bookingReference/);
  assert.match(flight,/orientation="vertical"/);
  assert.match(flight,/torn=\{passed \|\| detached\}/);
  assert.match(flight,/flight\.departure\.location/);
  assert.match(flight,/flight\.arrival\.location/);
  assert.doesNotMatch(tickets,/bookingReference|localStorage|sessionStorage|fetch\(|[Rr]estore|[Rr]eplay/);
  assert.match(view,/case "flights": return isPack\s*\? <FlightTicketRow/);
  assert.match(pkg("src/travel-document/travel-document.css"),/\.private-pack__flight-track\{display:flex;/);
  assert.match(pkg("src/travel-document/TearTicket.tsx"),/from "motion\/react"/);
  assert.equal(JSON.parse(pkg("package.json")).dependencies.motion,"14.14.0");
});
