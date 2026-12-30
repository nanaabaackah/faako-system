import test from "node:test";
import assert from "node:assert/strict";
import { clientPreview } from "../src/travel-plans/client-preview.js";
import { buildPackProjection } from "../src/travel-plans/pack-client.js";
import { projectProposal } from "../src/travel-plans/proposal-client.js";
import { isTravelPlanWrite } from "../src/travel-plans/request-limits.js";

const uid = n => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const base = { schemaVersion: 1, trip: { title: "Trip", destination: "Accra", startDate: "2027-01-01", endDate: "2027-01-10", currency: "GHS" }, cover: { layout: "classic", headline: "Trip", heroMediaId: uid(20) }, closing: { heading: "Enjoy", message: "Safe travels" } };
const stay = { id: uid(2), type: "accommodation", title: "Stay", layout: "classic", visible: true, content: { items: [{ id: uid(3), name: "Hotel", location: "Accra", checkIn: "2027-01-01", checkOut: "2027-01-02", bookingReference: "PRIVATE-REFERENCE", notes: "INTERNAL-SUPPLIER", media: [{ mediaId: uid(22), alt: "Hotel" }] }] } };
const hidden = { id: uid(7), type: "dining", title: "Hidden", layout: "classic", visible: false, content: { items: [{ id: uid(8), heading: "Private" }] } };
const documents = { id: uid(9), type: "documents", title: "Documents", layout: "classic", visible: true, content: { items: [
  { id: uid(10), documentId: uid(11), label: "Hotel voucher", classification: "standard", description: "Show at check-in" },
  { id: uid(12), documentId: uid(13), label: "Passport scan", classification: "sensitive" },
] } };

test("pack preview is the client projection, with staff media ids kept out of the document", () => {
  const body = { ...base, sections: [stay, hidden, documents] };
  const preview = clientPreview("pack", body);
  const expected = buildPackProjection({ ...body, sections: [stay, hidden] });
  assert.equal(preview.kind, "pack");
  assert.deepEqual(preview.document, expected.pack);
  assert.deepEqual(preview.photoMedia, Object.fromEntries(expected.photoRefs));
  assert.equal(preview.photoMedia[preview.document.cover.photo.ref], uid(20));
  const json = JSON.stringify(preview.document);
  for (const secret of ["PRIVATE-REFERENCE", "INTERNAL-SUPPLIER", "Hidden", uid(20), uid(22), uid(11)]) assert.equal(json.includes(secret), false);
  // Only standard documents can ever be granted to a traveller.
  assert.deepEqual(preview.documents, [{ id: uid(10), label: "Hotel voucher", description: "Show at check-in" }]);
});

test("proposal preview matches the proposal client projection", () => {
  const body = { ...base, sections: [stay, hidden] };
  const preview = clientPreview("proposal", body);
  assert.deepEqual(preview, { kind: "proposal", document: projectProposal(body), photoMedia: {}, documents: [] });
  assert.equal(JSON.stringify(preview).includes("PRIVATE-REFERENCE"), false);
});

test("preview validates the draft and shares the travel plan body limit", () => {
  assert.throws(() => clientPreview("pack", { ...base, sections: "invalid" }));
  assert.equal(isTravelPlanWrite("POST", "/api/agent/travel-plans/TP-A10000000001/client-preview"), true);
  assert.equal(isTravelPlanWrite("GET", "/api/agent/travel-plans/TP-A10000000001/client-preview"), false);
});
