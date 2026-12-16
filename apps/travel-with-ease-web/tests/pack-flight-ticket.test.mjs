import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("final pack flight tickets are vertical with a reversible decorative stub",()=>{
  const flight=source("src/components/PackFlightTicket.jsx"),client=source("src/components/ProposalClient.jsx");
  assert.match(flight,/orientation="vertical"/);
  assert.match(flight,/torn=\{torn\}/);
  assert.match(flight,/setTorn\(false\)/);
  assert.match(flight,/flight\.departure\.location/);
  assert.match(flight,/flight\.arrival\.location/);
  assert.doesNotMatch(flight,/bookingReference|localStorage|fetch\(/);
  assert.match(client,/case "flights": content=isPack\?/);
  assert.match(source("src/components/TearTicket.jsx"),/from "motion\/react"/);
  assert.equal(JSON.parse(source("package.json")).dependencies.motion,"14.14.0");
});
