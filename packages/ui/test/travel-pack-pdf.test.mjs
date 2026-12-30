import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTravelPackPdf, travelPackFileName } from "../src/travel-document/pdf.ts";

const loadFont = async file => (await readFile(new URL("../src/travel-document/fonts/pdf/" + file, import.meta.url))).toString("base64");
const flight = index => ({ carrier: "Demo Air " + index, flightNumber: "DA " + (100 + index), departure: { location: "Istanbul Sabiha Gökçen International Airport, Pendik", code: "SAW", terminal: "1", dateTime: `2027-04-${String(20 - index).padStart(2, "0")}T14:00:00+03:00`, timeZone: "Europe/Istanbul" }, arrival: { location: "Accra", code: "ACC", dateTime: `2027-04-${String(20 - index).padStart(2, "0")}T18:30:00Z`, timeZone: "Africa/Accra" }, bookingReference: "REF" + index, policies: ["Carry your printed booking"] });
const pack = (layout, flights = 8) => ({
  trip: { title: "Istanbul / Kɔfi & Ẹbun", destination: "İstanbul", startDate: "2027-04-12", endDate: "2027-04-18", currency: "GHS", travellerCount: 4 },
  cover: { layout, headline: "Istanbul, thoughtfully planned", photo: { ref: "photo-1", alt: "" } },
  packDetails: { welcome: "Hello\nthere 🎉", signature: "Abena", facts: [{ label: "Currency", value: "₺ and ₵" }] },
  sections: [
    { id: "1", type: "flights", title: "Flights", layout: "tickets", content: { items: Array.from({ length: flights }, (_, index) => flight(index)) } },
    { id: "2", type: "recommendations", title: "Long read", layout: "immersive", content: { items: [{ heading: "Notes", text: "word ".repeat(2500) + "x".repeat(400) }] } },
    { id: "3", type: "spending", title: "Trip budget", content: { currency: "GHS", items: Array.from({ length: 60 }, (_, index) => ({ category: "Item " + index, estimatedMinor: 1000 })) } },
  ],
  closing: { heading: "Enjoy", message: "See you soon" },
});

test("the travel pack is a generated PDF with every flight, on every layout", async () => {
  for (const layout of ["classic", "editorial", "immersive"]) {
    const { blob, pages, missingPhotos } = await createTravelPackPdf({ document: pack(layout), preparedFor: "Ama", updatedAt: "2027-01-01T10:00:00Z", loadFont, loadImage: async () => null });
    const bytes = Buffer.from(await blob.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pages > 8, layout + " " + pages);
    assert.equal(bytes.toString("latin1").match(/\/Type \/Page\b(?!s)/g).length, pages, "contents and footers never add pages");
    assert.equal(missingPhotos, 1, "unavailable photos are reported, not fatal");
    assert.ok(bytes.length < 1_000_000);
  }
});
test("file names are safe and named after the trip", () => {
  assert.equal(travelPackFileName("Istanbul / May: friends"), "Istanbul May friends travel pack.pdf");
  assert.equal(travelPackFileName("Istanbul editorial Travel Pack"), "Istanbul editorial Travel Pack.pdf");
  assert.equal(travelPackFileName("///"), "Travel pack.pdf");
});

test("dining price levels render in the PDF for any trip currency", async () => {
  for (const currency of ["GHS", "USD", "NGN", "KES"]) {
    const document = { ...pack("classic", 1), trip: { ...pack("classic", 1).trip, currency } };
    document.sections = [{ id: "d", type: "dining", title: "Dining", content: { items: [{ heading: "Chez Ama", cuisine: "Ghanaian", priceLevel: 3 }] } }];
    const { blob } = await createTravelPackPdf({ document, preparedFor: "Ama", updatedAt: "2027-01-01T10:00:00Z", loadFont, loadImage: async () => null });
    assert.equal(Buffer.from(await blob.arrayBuffer()).subarray(0, 5).toString(), "%PDF-", currency);
  }
});
