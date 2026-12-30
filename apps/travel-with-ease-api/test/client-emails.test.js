import test from "node:test";
import assert from "node:assert/strict";
import { firstName, tripDates, tripLine, tripName } from "../src/notifications/trip-details.js";
import { enquiryTemplate, proposalDeliveryTemplate, proposalSubject, proposalVerificationTemplate, travelPackDeliveryTemplate, travelPackSubject } from "../src/notifications/enquiry-template.js";
import { defaultTemplateCopies } from "../src/notifications/template-catalogue.js";
import { proposalPayload } from "../src/travel-plans/proposal-delivery.js";
import { packPayload } from "../src/travel-plans/pack-outbox.js";

const url = "https://staging.travelwitheasegh.com/proposal#access=synthetic";
const trip = { name: "Dr. Ama Mensah", destination: "Lisbon", startDate: "2027-02-12", endDate: "2027-02-19" };

test("greeting names handle titles, initials, blanks and link-like text", () => {
  for (const [name, expected] of [["Ama Mensah", "Ama"], ["Dr. Ama Mensah", "Ama"], ["Mrs Mensah", "Mrs Mensah"], ["J. Mensah", "J. Mensah"], ["  Kofi ", "Kofi"], ["", ""], ["Mr", ""], [null, ""], ["win.example.com", ""], ["https://x.test now", ""]]) assert.equal(firstName(name), expected, String(name));
});
test("trip wording reads naturally for simple, long, undecided and missing destinations", () => {
  assert.equal(tripName("Lisbon"), "Lisbon trip");
  assert.equal(tripName("Istanbul, Türkiye"), "trip to Istanbul, Türkiye");
  assert.equal(tripName("Istanbul, Türkiye", "proposal"), "proposal for Istanbul, Türkiye");
  for (const value of ["", undefined, "Not sure yet", "I’m not sure", "Help me choose", "Undecided", "visit evil.example", "x".repeat(80)]) assert.equal(tripName(value), "trip", String(value));
  assert.equal(tripName("St. Lucia"), "St. Lucia trip");
  assert.equal(tripDates("2027-02-12", "2027-02-19"), "12–19 Feb 2027");
  assert.equal(tripDates("2027-02-26", "2027-03-02"), "26 Feb – 2 Mar 2027");
  assert.equal(tripDates("2026-12-29", "2027-01-03"), "29 Dec 2026 – 3 Jan 2027");
  assert.equal(tripDates("2027-02-12", "2027-02-12"), "12 Feb 2027");
  assert.equal(tripDates("soon", "later"), "");
  assert.equal(tripLine({ destination: "Lisbon", dates: "Next year", travellers: 1 }), "Lisbon · Next year · 1 traveller");
  assert.equal(tripLine({}), "");
});
test("every client email is personal, brief and equivalent in HTML and text", () => {
  const emails = [
    proposalDeliveryTemplate({ ...trip, url, openUntil: "28 December 2026" }),
    travelPackDeliveryTemplate({ ...trip, url, accessUntil: "27 February 2027" }),
    enquiryTemplate({ name: trip.name, continuation: true, ctaUrl: url, context: { details: { destination: "Lisbon", travelTimeframe: "2027-02-12 to 2027-02-19" } } }),
  ];
  for (const { subject, html, text } of emails) {
    assert.match(subject, /^Your Lisbon (?:proposal|travel pack|trip), Ama$/);
    for (const output of [html, text]) for (const value of ["Hello Ama,", "Lisbon · 12–19 Feb 2027", "Talk soon,", "Nana", url]) assert.ok(output.includes(value), value);
    assert.doesNotMatch(html + text, /undefined|null|\{\{|sent automatically/);
    assert.ok(text.split("Talk soon,")[0].replace(url, "").split(/\s+/).length < 75, "stays short");
    assert.doesNotMatch(html + text, /Travel With Ease team/);
  }
});
test("updated documents say so, in the subject history records as well", () => {
  assert.match(proposalDeliveryTemplate({ ...trip, url, updated: true }).text, /We’ve updated your Lisbon proposal\./);
  assert.match(travelPackDeliveryTemplate({ ...trip, url, updated: true }).text, /We’ve updated your Lisbon travel pack\./);
  assert.equal(proposalSubject({ ...trip, updated: true, staging: true }), "[STAGING] Your updated Lisbon proposal, Ama");
  assert.equal(travelPackSubject({ name: "", destination: "Istanbul, Türkiye" }), "Your travel pack for Istanbul, Türkiye");
  assert.equal(proposalSubject({ ...trip, destination: "Istanbul, Türkiye" }), "Your proposal for Istanbul, Türkiye");
});
test("outbox payloads carry the recipient and trip, and tell a first send from an update", () => {
  const config = { environment: "production", from: "Travel With Ease <info@example.com>", portalOrigin: "https://portal.travelwitheasegh.com" };
  const share = { environment: "production", recipient_email: "a@example.com", recipient_name: "Ama Mensah", destination: "Lisbon", start_date: "2027-02-12", end_date: "2027-02-19", trip_end_date: "2027-02-19", expires_at: "2027-02-27T00:00:00.000Z" };
  const caps = { issueLink: () => "synthetic" };
  assert.match(proposalPayload(config, share, caps).text, /is ready\.[\s\S]*open until 27 February 2027/);
  assert.match(proposalPayload(config, { ...share, refreshed_at: new Date() }, caps).subject, /^Your updated Lisbon proposal, Ama$/);
  assert.match(packPayload(config, share, caps).text, /Lisbon · 12–19 Feb 2027/);
  assert.match(packPayload(config, { ...share, updated: true }, caps).text, /We’ve updated/);
});
test("the verification email shows the code without a button or a private link", () => {
  const email = proposalVerificationTemplate({ code: "012345", name: "Ama Mensah", destination: "Lisbon", pack: true });
  assert.match(email.text, /012345[\s\S]*Hello Ama,[\s\S]*open your Lisbon travel pack\. It works once, for 10 minutes/);
  assert.doesNotMatch(email.subject, /012345/);
  assert.doesNotMatch(email.text + email.html, /#access=|undefined/);
  assert.throws(() => proposalVerificationTemplate({ code: "12" }));
});
test("missing details and unsafe input never leave gaps, markup or injected links", () => {
  for (const [slug, copy] of Object.entries(defaultTemplateCopies).filter(([slug]) => slug !== "staff-invitation")) {
    const bare = enquiryTemplate({ copy });
    assert.equal(bare.subject, "Your trip", slug);
    assert.match(bare.text, /Hello,/);
    assert.doesNotMatch(bare.text, /\{\{|undefined| ,|\n{3,}/, slug);
    const unsafe = enquiryTemplate({ copy, name: "https://evil.example\r\nBcc: x", context: { details: { destination: "<b>win</b> www.evil.example", travelTimeframe: "<script>x</script>", travellers: "<i>2</i>" } } });
    assert.doesNotMatch(unsafe.subject + unsafe.html, /evil\.example|<script>|<i>2|[\r\n]Bcc/);
  }
});
