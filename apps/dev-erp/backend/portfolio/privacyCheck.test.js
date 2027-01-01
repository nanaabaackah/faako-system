import assert from "node:assert/strict";
import test from "node:test";
import { checkPortfolioPrivacy } from "./privacyCheck.js";
import { minimal } from "./portfolioTestContent.js";

// Fake secrets are assembled at run time so no secret-shaped text sits in the repository.
const fake = (...parts) => parts.join("");
const FAKE_PAYMENT_KEY = fake("sk_", "live_", "Z".repeat(24));
const withText = (text, at = "summary") => { const content = minimal(); content.caseStudies[0][at] = text; return content; };

test("the site as it is today raises nothing", () => {
  assert.deepEqual(checkPortfolioPrivacy(minimal()), { blocking: [], warnings: [] });
});

test("anything that looks like a secret blocks publishing and is never shown in full", () => {
  const secrets = [
    FAKE_PAYMENT_KEY,
    fake("gh", "p_", "Q".repeat(36)),
    fake("AK", "IA", "Q".repeat(16)),
    fake("-----BEGIN RSA ", "PRIVATE KEY-----"),
    fake("xo", "xb-", "1".repeat(12), "-", "q".repeat(10)),
    fake("re", "_", "q".repeat(20)),
    fake("Bearer ", "q".repeat(30)),
    fake("postgresql://", "admin:", "not-a-password", "@db.internal:5432/erp"),
  ];
  for (const secret of secrets) {
    const { blocking } = checkPortfolioPrivacy(withText(`Note: ${secret} here.`));
    assert.equal(blocking.length, 1, secret);
    assert.equal(blocking[0].path, "caseStudies.0.summary");
    assert.ok(!blocking[0].excerpt.includes(secret.slice(6, -3)), `${secret} is masked`);
  }
});

test("other emails, repository links, internal addresses and prices are warnings", () => {
  const { warnings } = checkPortfolioPrivacy(withText(
    "Ask kofi@client.example. Code at https://github.com/nanaabaackah/private-erp. Staging on erp-api.up.railway.app and localhost:5173. Budget was GHS 12,000 or $900.",
  ));
  assert.deepEqual(warnings.map((item) => [item.kind, item.excerpt]), [
    ["an email address", "kofi@client.example"],
    ["a link to a code repository", "https://github.com/nanaabaackah/private-erp."],
    ["an internal address", "erp-api.up.railway.app"],
    ["an internal address", "localhost:5173"],
    ["a price", "GHS 12,000"],
    ["a price", "$900"],
  ]);
});

test("the site's own contact email and a profile page are not warnings", () => {
  const content = withText("Email hello@example.com or see https://github.com/nanaabaackah/ and https://gitlab.com/nana");
  assert.deepEqual(checkPortfolioPrivacy(content).warnings, []);
});

test("warnings already public are not repeated, but secrets always block", () => {
  const baseline = withText("Budget was GHS 12,000.");
  assert.deepEqual(checkPortfolioPrivacy(withText("Budget was GHS 12,000."), baseline).warnings, []);
  assert.equal(checkPortfolioPrivacy(withText("Budget was GHS 15,000."), baseline).warnings.length, 1);
  const secret = withText(FAKE_PAYMENT_KEY);
  assert.equal(checkPortfolioPrivacy(secret, secret).blocking.length, 1);
});
