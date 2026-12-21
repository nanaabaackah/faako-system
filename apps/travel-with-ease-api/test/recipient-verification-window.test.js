import test from "node:test";
import assert from "node:assert/strict";
import { RecipientVerification } from "../src/travel-plans/recipient-verification.js";

const id = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");

function verification(prior) {
  const statements = [];
  const query = async (sql) => {
    statements.push(sql);
    if (/^SELECT send_count/.test(sql)) return { rows: prior ? [prior] : [] };
    return { rows: [], rowCount: 1 };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const sender = { config: { from: "Travel With Ease <noreply@example.invalid>" }, sendMessage: async () => "provider-id" };
  const service = new RecipientVerification(pool, id(1), "test", {}, Buffer.alloc(32, 3), sender, "pack");
  service.access = async () => ({ share: { id: id(2), participant_id: null, recipient_email: "traveller@example.invalid" }, plan: { id: id(3) } });
  return { service, statements };
}

test("ten codes in the current day are refused until the window passes", async () => {
  const { service } = verification({ send_count: 10, cooling_down: false, recent: true });
  await assert.rejects(service.requestCode("p1.link", "req"), { status: 429 });
});

test("a long-lived pack link can request codes again after a quiet day", async () => {
  const { service, statements } = verification({ send_count: 10, cooling_down: false, recent: false });
  assert.deepEqual(await service.requestCode("p1.link", "req"), { sent: true, retryAfterSeconds: 60 });
  const upsert = statements.find((sql) => sql.includes("ON CONFLICT(organisation_id,share_id)"));
  assert.match(upsert, /send_count=CASE WHEN twe\.travel_pack_verifications\.issued_at>now\(\)-interval '24 hours' THEN twe\.travel_pack_verifications\.send_count\+1 ELSE 1 END/);
});

test("the one-minute resend cooldown still applies", async () => {
  const { service } = verification({ send_count: 1, cooling_down: true, recent: true });
  await assert.rejects(service.requestCode("p1.link", "req"), { status: 429 });
});
