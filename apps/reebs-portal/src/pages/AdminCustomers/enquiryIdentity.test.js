import assert from "node:assert/strict";
import test from "node:test";
import { getEnquiryDifferences, isWebsiteEnquiry } from "./enquiryIdentity.js";

const customer = { name: "Ama Mensah", email: "ama@example.com", phone: "+233 24 123 4567" };

test("website form enquiries are marked as unverified sources", () => {
  assert.equal(isWebsiteEnquiry({ source: "contact_form" }), true);
  assert.equal(isWebsiteEnquiry({ source: "website" }), true);
  assert.equal(isWebsiteEnquiry({ source: "phone" }), false);
  assert.equal(isWebsiteEnquiry(null), false);
});

test("matching details, in any common format, show no differences", () => {
  assert.deepEqual(
    getEnquiryDifferences({ name: " ama  MENSAH ", email: "AMA@example.com ", phone: "0241234567" }, customer),
    []
  );
});

test("details that differ from the stored customer are listed with what the form said", () => {
  assert.deepEqual(
    getEnquiryDifferences({ name: "Ama M.", email: "other@example.com", phone: "0209998888" }, customer),
    [
      { label: "Name", submitted: "Ama M." },
      { label: "Email", submitted: "other@example.com" },
      { label: "Phone", submitted: "0209998888" },
    ]
  );
});

test("a field the visitor left blank is not reported", () => {
  assert.deepEqual(getEnquiryDifferences({ name: "", email: null, phone: "0241234567" }, customer), []);
});
