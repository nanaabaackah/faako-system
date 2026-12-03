import test from "node:test";
import assert from "node:assert/strict";
import { editorialFields } from "../../travel-with-ease-api/src/content/editorial-fields.js";
import { placementSlots } from "../../travel-with-ease-api/src/content/placement-catalogue.js";
import { legacyEditorialPages, pagePresentation } from "../src/lib/pagePresentation.js";

test("homepage CMS follows the rendered public journey", () => {
  assert.deepEqual(pagePresentation.home.map(item => item.label), [
    "Hero", "About introduction", "Our services", "Featured packages",
    "How It Works", "Travel Footprint", "Before You Go / Travel Tips",
    "Closing CTA", "Traveller Reviews", "Enquiry section", "Footer",
  ]);
});

test("presentation fields and image placements map to authoritative catalogues", () => {
  for (const [page, sections] of Object.entries(pagePresentation)) {
    const mappedFields = sections.flatMap(item => item.fieldKeys || []);
    const knownFields = new Set((editorialFields[page] || []).map(item => item[0]));
    assert.deepEqual([...new Set(mappedFields)].sort(), mappedFields.slice().sort(), `${page} maps a field more than once`);
    for (const key of mappedFields) assert.ok(knownFields.has(key), `${page}.${key} is not an editorial field`);
    const knownSlots = new Set(placementSlots(page).map(item => item.id));
    for (const slot of sections.flatMap(item => item.imageSlots || [])) assert.ok(knownSlots.has(slot), `${page}.${slot} is not an image placement`);
  }
});

test("redirected Travel Tips records are retained outside the normal journey", () => {
  assert.equal(legacyEditorialPages["travel-tips"].replacement, "journal");
  assert.equal(Object.hasOwn(pagePresentation, "travel-tips"), false);
});
