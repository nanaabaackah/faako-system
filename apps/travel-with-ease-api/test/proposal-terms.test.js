import test from "node:test";
import assert from "node:assert/strict";
import { proposalTermsText, publishedProposalTerms, PROPOSAL_TERMS_MAX_LENGTH } from "../src/travel-plans/proposal-terms.js";

const id = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const page = body => ({ query: async sql => {
  assert.match(sql, /published_body/, "Only the published page is read");
  return { rows: body ? [{ body, revision_id: id, created_at: "2027-01-01T09:00:00Z", published_revision_id: id }] : [] };
} });

test("proposal terms are the Terms page as plain text, in website order", () => {
  const text = proposalTermsText({
    heading: "Booking and planning terms", body: "Read these **terms** first.",
    entries: [
      { heading: "Planning fee", text: "Paid *before* planning starts.\n\n1. Deposit first\n2. Balance later", attribution: "", section: "A" },
      { heading: "Refunds", text: "- Within 7 working days\n- At no charge", attribution: "Updated January 2027", section: "A" },
      { heading: "Package deposit", text: "A GHS 5,000 deposit per person.", attribution: "", section: "B" },
    ],
  });
  assert.equal(text, [
    "Read these terms first.",
    "Section A",
    "Planning fee\nPaid before planning starts.\n\n1. Deposit first\n2. Balance later",
    "Refunds\n• Within 7 working days\n• At no charge\nUpdated January 2027",
    "Section B",
    "Package deposit\nA GHS 5,000 deposit per person.",
  ].join("\n\n"));
  assert.doesNotMatch(text, /\*|<|>/, "No formatting marks or markup reach the client");
});

test("untagged legacy entries group like the website: the first four are Section A", () => {
  const entries = Array.from({ length: 6 }, (_, index) => ({ heading: `Term ${index + 1}`, text: "Text", attribution: "" }));
  const text = proposalTermsText({ entries });
  assert.equal(text.match(/Section [AB]/g).join(","), "Section A,Section B");
  assert.ok(text.indexOf("Section B") > text.indexOf("Term 4") && text.indexOf("Section B") < text.indexOf("Term 5"));
});

test("sending needs a published Terms page that fits on a proposal", async () => {
  await assert.rejects(publishedProposalTerms(page(null), id), { status: 409, message: /Publish the Terms page/ });
  await assert.rejects(publishedProposalTerms(page({ entries: [] }), id), { status: 409, message: /Publish the Terms page/ });
  const long = { entries: [{ heading: "Long", text: "x".repeat(PROPOSAL_TERMS_MAX_LENGTH), attribution: "" }] };
  await assert.rejects(publishedProposalTerms(page(long), id), { status: 409, message: /too long/ });
  const terms = await publishedProposalTerms(page({ entries: [{ heading: "Fee", text: "Paid first.", attribution: "" }] }), id);
  assert.deepEqual(terms, { version: "REV-20270101-1A2B3C4D5E6F", text: "Section A\n\nFee\nPaid first." });
});
