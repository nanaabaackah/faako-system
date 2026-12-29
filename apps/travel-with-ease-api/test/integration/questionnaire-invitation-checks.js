import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createContinuationLinks } from "../../src/enquiries/continuation-links.js";
import {
  INVITATIONS_PER_DAY, QuestionnaireInvitationOutbox, QuestionnaireInvitations, deliverOneQuestionnaireInvitation,
} from "../../src/enquiries/questionnaire-invitations.js";
import { EmailTemplates } from "../../src/notifications/templates.js";
import { transactionalDefaults } from "../../src/notifications/transactional-templates.js";

// Staff send and resend the private questionnaire. Every send starts 14 fresh
// days, only the newest link opens, and the limits hold. Runs as the runtime role.
export async function questionnaireInvitationChecks({ pool, organisationId, staffId, leads, completion }) {
  const owner = { id: staffId, role: "owner", organisationId };
  const links = createContinuationLinks({ secret: Buffer.alloc(32, 7), origin: "http://localhost:4328" });
  const client = await pool.connect();
  await client.query("SET ROLE twe_test_runtime");
  const query = (...args) => client.query(...args);
  const runtime = { query, connect: async () => ({ query, release() {} }) };
  // Backdating a send moves this clock on by the same time, so each link's
  // expiry is as far apart as the sends are.
  let clockNow = Date.now();
  const service = new QuestionnaireInvitations(runtime, organisationId, "test", links, { clock: () => clockNow });
  const created = [];
  const enquiry = async ({ source = "website_intake", email = "invite-drill@example.invalid", daysAgo = 0, details = {} } = {}) => {
    const id = randomUUID();
    created.push(id);
    await pool.query(`INSERT INTO twe.enquiries (id, organisation_id, kind, status, contact, details, notice_at, created_at)
      VALUES ($1, $2, 'personalised', 'new', $3, $4, now(), now()-make_interval(days=>$5))`, [id, organisationId,
      { name: "Invite Drill", ...(email ? { email } : {}), phone: "+233200000004" },
      { source, entryType: "general", destination: "Cape Coast", ...details }, daysAgo]);
    return id;
  };
  const send = (id, key = randomUUID()) => service.send(id, key, owner, "invite-drill-" + randomUUID());
  const backdate = async (id, minutes) => {
    clockNow += minutes * 60_000;
    await pool.query("UPDATE twe.questionnaire_invitations SET created_at=created_at-make_interval(mins=>$2) WHERE enquiry_id=$1", [id, minutes]);
  };
  try {
    // An enquiry created 20 days ago: its first link has expired, a resend opens.
    const old = await enquiry({ daysAgo: 20 });
    const createdAt = (await pool.query("SELECT created_at FROM twe.enquiries WHERE id=$1", [old])).rows[0].created_at;
    const firstLink = links.issue(old, createdAt);
    assert.equal(links.verify(firstLink.token), null, "The 14-day link from the enquiry has expired");
    const key = randomUUID();
    const sent = await send(old, key);
    assert.equal(sent.replayed, false);
    const expiry = new Date(sent.invitation.linkExpiresAt).getTime();
    assert.ok(Math.abs(expiry - (Date.now() + 14 * 86_400_000)) < 60_000, "A resend issues 14 days from now");
    assert.equal((await send(old, key)).replayed, true, "A retried send is not sent twice");
    const freshLink = links.issue(old, expiry - 14 * 86_400_000);
    const verified = links.verify(freshLink.token);
    assert.ok(verified);
    assert.ok(await leads.continuationContext(old, verified.expiresAt));
    // A tampered link fails its signature.
    const tampered = freshLink.token.slice(0, -2) + (freshLink.token.endsWith("AA") ? "BB" : "AA");
    assert.equal(links.verify(tampered), null);

    // Cooldown, then the daily cap for one enquiry.
    await assert.rejects(send(old), { status: 429 });
    const cooling = await service.list(old);
    assert.equal(cooling.canSend, false);
    assert.match(cooling.unavailableReason, /last 10 minutes/, "The history gives the same reason the send would");
    await backdate(old, 15);
    await send(old);
    await backdate(old, 15);
    await send(old);
    await backdate(old, 15);
    await assert.rejects(send(old), error => error.status === 429 && /3 times a day/.test(error.message));

    // Only the newest link opens; the earlier one is refused, even to complete.
    const latest = (await service.list(old)).items;
    assert.equal(latest.length, 3);
    assert.deepEqual(latest.map(item => item.current), [true, false, false]);
    assert.equal(latest[0].sentBy.length > 0, true);
    assert.equal(await leads.continuationContext(old, verified.expiresAt), null, "An older link stops working after a resend");
    await assert.rejects(leads.completeEnquiryContinuation(old, completion(), verified.expiresAt), { code: "enquiry_continuation_unavailable" });
    const newest = latest[0].linkExpiresAt;
    assert.equal((await leads.completeEnquiryContinuation(old, completion(), newest)).status, "completed");

    // Reuse after completion: the link no longer opens and nothing more is sent.
    assert.equal(await leads.continuationContext(old, newest), null);
    await backdate(old, 24 * 60);
    await assert.rejects(send(old), error => error.status === 409 && /already completed/.test(error.message));
    const done = await service.list(old);
    assert.equal(done.items.every(item => !item.current), true);
    assert.equal(done.canSend, false);
    assert.match(done.unavailableReason, /already completed/);
    const ready = await enquiry();
    assert.deepEqual(await service.list(ready), { completedAt: null, canSend: true, unavailableReason: null, items: [] });
    created.pop();
    await pool.query("DELETE FROM twe.enquiries WHERE id=$1", [ready]);

    // Other refusals: no email address, archived, anonymised.
    await assert.rejects(send(await enquiry({ email: null })), error => error.status === 409 && /email address/.test(error.message));
    const archived = await enquiry();
    await pool.query("UPDATE twe.enquiries SET archived_at=now() WHERE id=$1", [archived]);
    await assert.rejects(send(archived), { status: 409 });

    // A staff-recorded WhatsApp enquiry is pinned to a questionnaire and can be completed.
    const manual = await enquiry({ source: "manual_whatsapp", details: { summary: "Asked on WhatsApp" } });
    const before = Number((await pool.query("SELECT version FROM twe.enquiries WHERE id=$1", [manual])).rows[0].version);
    const manualSent = await send(manual);
    const pinned = (await pool.query("SELECT version, details FROM twe.enquiries WHERE id=$1", [manual])).rows[0];
    assert.equal(pinned.details.pinnedQuestionnaireVersion, manualSent.invitation.questionnaireVersion);
    assert.equal(Number(pinned.version), before + 1);
    const opened = await leads.continuationContext(manual, manualSent.invitation.linkExpiresAt);
    assert.equal(opened.questionnaireVersion, manualSent.invitation.questionnaireVersion);

    // Delivery: once, to the test mailbox, with the recorded link; replaced sends are cancelled.
    const delivered = [];
    const sender = { async sendMessage(payload, key) { delivered.push({ payload, key }); return "invite-provider-" + delivered.length; } };
    const outbox = new QuestionnaireInvitationOutbox(runtime, organisationId, { environment: "test", from: "Travel With Ease <hello@travelwitheasegh.com>" }, links);
    await pool.query("UPDATE twe.questionnaire_invitations SET delivery_status='cancelled' WHERE organisation_id=$1 AND enquiry_id<>$2 AND delivery_status='pending'", [organisationId, manual]);
    assert.equal(await deliverOneQuestionnaireInvitation(outbox, sender), true);
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0].payload.to, ["testing@travelwitheasegh.com"]);
    assert.match(delivered[0].payload.subject, /^\[STAGING\] /);
    const token = delivered[0].payload.text.match(/#continue=([^\s]+)/)[1];
    assert.equal(links.verify(token).expiresAt, new Date(manualSent.invitation.linkExpiresAt).toISOString());
    const message = (await pool.query("SELECT m.status,m.provider_id,m.template_key FROM twe.questionnaire_invitations i JOIN twe.communication_messages m ON m.id=i.message_id WHERE i.id=$1", [manualSent.invitation.id])).rows[0];
    assert.deepEqual(message, { status: "sent", provider_id: "invite-provider-1", template_key: "questionnaire-invitation" });
    assert.equal(await deliverOneQuestionnaireInvitation(outbox, sender), false, "Nothing is sent twice");
    const replaced = await enquiry();
    await send(replaced);
    await backdate(replaced, 15);
    await send(replaced);
    const claimedFirst = [];
    for (let attempt = 0; attempt < 2; attempt++) claimedFirst.push(await deliverOneQuestionnaireInvitation(outbox, sender));
    assert.deepEqual(claimedFirst, [true, true]);
    const statuses = (await pool.query("SELECT id,delivery_status FROM twe.questionnaire_invitations WHERE enquiry_id=$1 ORDER BY link_expires_at", [replaced])).rows.map(row => row.delivery_status);
    assert.deepEqual(statuses, ["cancelled", "sent"], "A send replaced before delivery never goes out");

    // Daily cap for the business.
    const filler = await enquiry();
    const fillerMessage = async () => {
      const id = randomUUID();
      await pool.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject)
        VALUES($1,$2,'test','enquiry',$3,'filler@example.invalid','questionnaire-invitation','Filler')`, [id, organisationId, filler]);
      return id;
    };
    const used = Number((await pool.query("SELECT count(*) AS n FROM twe.questionnaire_invitations WHERE organisation_id=$1 AND environment='test' AND created_at>now()-interval '24 hours'", [organisationId])).rows[0].n);
    for (let index = used; index < INVITATIONS_PER_DAY; index++) {
      await pool.query(`INSERT INTO twe.questionnaire_invitations (id,organisation_id,environment,enquiry_id,message_id,questionnaire_version,link_expires_at,sent_by,request_id,delivery_status,created_at)
        VALUES ($1,$2,'test',$3,$4,'2026-11-21.1',now()+interval '14 days',$5,'filler','cancelled',now()-interval '2 hours')`,
      [randomUUID(), organisationId, filler, await fillerMessage(), staffId]);
    }
    await assert.rejects(send(await enquiry()), error => error.status === 429 && /sending limit/.test(error.message));

    // The invitation and feedback wording can now be saved.
    const templates = new EmailTemplates(runtime, organisationId);
    for (const slug of ["questionnaire-invitation", "feedback-request"]) {
      const { ctaLabel, ...rest } = transactionalDefaults[slug];
      await templates.change(owner, "invite-template-" + slug, 0, { ...rest, ctaLabel: ctaLabel + " now" }, false, slug);
    }
    const audits = await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='enquiries.questionnaire_sent' AND record_id=ANY($2::uuid[])", [organisationId, created]);
    assert.equal(audits.rows[0].n, 6, "One audit record per send; a replayed send writes none");
  } finally {
    await client.query("RESET ROLE");
    client.release();
  }
}
