import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWorkspaceFixture } from "./fixtures/workspace.js";

const planned = "10000000-0000-4000-8000-000000000003";
const noSource = "10000000-0000-4000-8000-000000000001";
const path = id => `/api/agent/inquiries/${id}/questionnaire-invitations`;
const source = file => readFile(new URL(file, import.meta.url), "utf8");

test("the demo sends the questionnaire once per key, then holds the cooldown", async () => {
  const fixture = createWorkspaceFixture({ interactivePreview: true });
  assert.deepEqual(await fixture.get(path(planned)), { completedAt: null, canSend: true, unavailableReason: null, items: [] });
  const key = crypto.randomUUID();
  const sent = await fixture.post(path(planned), { json: { idempotencyKey: key } });
  assert.equal(Date.parse(sent.linkExpiresAt) - Date.parse(sent.sentAt), 14 * 86_400_000);
  assert.deepEqual(await fixture.post(path(planned), { json: { idempotencyKey: key } }), sent, "A retried send is not sent twice");
  const history = await fixture.get(path(planned));
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].current, true);
  assert.equal(history.canSend, false);
  assert.match(history.unavailableReason, /last 10 minutes/);
  await assert.rejects(fixture.post(path(planned), { json: { idempotencyKey: crypto.randomUUID() } }), { status: 429 });
});

test("the demo refuses enquiries that can't take the questionnaire, with the API's reason", async () => {
  const fixture = createWorkspaceFixture({ interactivePreview: true });
  const refused = await fixture.get(path(noSource));
  assert.equal(refused.canSend, false);
  assert.equal(refused.unavailableReason, "This enquiry can't receive the questionnaire.");
  await assert.rejects(fixture.post(path(noSource), { json: { idempotencyKey: crypto.randomUUID() } }), { status: 409 });
  await assert.rejects(fixture.post(path(planned), { json: { idempotencyKey: "not-a-key" } }), { status: 400 });
});

test("the panel confirms before sending, sends with CSRF and a stable key, and shows the server's reason", async () => {
  const panel = await source("../src/components/QuestionnaireInvitations.jsx");
  assert.match(panel, /<ERPConfirmDialog /);
  assert.match(panel, /setConfirming\(\{ key: crypto\.randomUUID\(\) \}\)/);
  assert.match(panel, /json: \{ idempotencyKey: confirming\.key \}, headers: \{ "X-CSRF-Token": session\.csrfToken \}/);
  assert.match(panel, /disabled=\{disabled \|\| sending \|\| !data\.canSend\}/);
  assert.match(panel, /data\.unavailableReason/);
  assert.match(panel, /Earlier links stop working\./);
  assert.match(panel, /dismissible=\{false\}/);
  assert.doesNotMatch(panel, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, "No emojis");
  const enquiries = await source("../src/components/Enquiries.jsx");
  assert.match(enquiries, /\{!selected\.anonymisedAt && <QuestionnaireInvitations /);
});
