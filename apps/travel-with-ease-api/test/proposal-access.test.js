import test from "node:test";
import assert from "node:assert/strict";
import { openProposalShare, logRefusedLink } from "../src/travel-plans/proposal-access.js";

const basePlan = { id: "plan", stage: "proposal", status: "sent", approved_revision_id: "r1" };
const baseShare = { id: "share", revision_id: "r1", recipient_email: "a@example.invalid", active: true, revoked_at: null, refreshed_at: null };
function open({ plan = {}, share = {}, link = true, proof = true } = {}, withProof = null) {
  const client = { query: async sql => ({ rows: /SELECT plan_id/.test(sql) ? [{ plan_id: "plan" }] : /travel_plans/.test(sql) ? [{ ...basePlan, ...plan }] : /proposal_shares/.test(sql) ? [{ ...baseShare, ...share }] : [] }) };
  const capabilities = { shareId: () => "share", verifyLink: () => link, isLegacyLink: () => false, verifyEarlierLink: () => false, verifyRecipient: () => proof };
  return openProposalShare(client, { organisationId: "tenant", environment: "test", capabilities }, "link", withProof);
}
test("a valid link with an outdated browser session asks for a new code", async () => {
  await assert.rejects(open({ proof: false }, "old-proof"), { status: 401, code: "verification_required" });
  assert.equal((await open({}, "proof")).share.id, "share");
});
test("an updated proposal stays open while its email is queued; a first send does not", async () => {
  assert.ok(await open({ plan: { status: "approved" }, share: { refreshed_at: new Date() } }));
  await assert.rejects(open({ plan: { status: "approved" } }), { status: 404, reason: "plan_status" });
  await assert.rejects(open({ plan: { status: "draft" }, share: { refreshed_at: new Date() } }), { status: 404, reason: "plan_status" });
});
test("refusals share one public message and log only a category", async () => {
  const logs = [];
  for (const [state, reason] of [[{ share: { revoked_at: new Date() } }, "revoked"], [{ share: { active: false } }, "expired"], [{ share: { revision_id: "r0" } }, "revision"], [{ link: false }, "signature"]]) {
    const error = await open(state).then(() => null, value => value);
    assert.equal(error.message, "This proposal link is unavailable or expired.");
    assert.equal(error.reason, reason);
    logRefusedLink({ warn: fields => logs.push(fields) }, "proposal.link_refused", error, "req");
    assert.deepEqual(logs.at(-1), { eventName: "proposal.link_refused", reason, requestId: "req" });
  }
});
