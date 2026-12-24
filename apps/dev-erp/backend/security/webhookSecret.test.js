import assert from "node:assert/strict";
import test from "node:test";
import { readWebhookSecret, webhookSecretMatches } from "./webhookSecret.js";

test("only the exact secret matches, and missing values never do", () => {
  assert.equal(webhookSecretMatches("s3cret", "s3cret"), true);
  assert.equal(webhookSecretMatches("s3cre", "s3cret"), false);
  assert.equal(webhookSecretMatches("", ""), false);
  assert.equal(webhookSecretMatches(undefined, "s3cret"), false);
});

test("the secret is read from headers, and from the address only when allowed", () => {
  const names = ["x-webhook-secret"];
  assert.equal(readWebhookSecret({ headers: { authorization: "Bearer a" }, query: { secret: "b" } }, names), "a");
  assert.equal(readWebhookSecret({ headers: { "x-webhook-secret": "c" } }, names), "c");
  assert.equal(readWebhookSecret({ headers: {}, query: { secret: "b" } }, names), "");
  assert.equal(readWebhookSecret({ headers: {}, query: { secret: "b" } }, names, { allowQuery: true }), "b");
  assert.equal(readWebhookSecret({ headers: {}, query: { secret: ["b"] } }, names, { allowQuery: true }), "");
});
