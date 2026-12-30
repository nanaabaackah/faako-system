// Test harness regression coverage, not a browser-accessible workspace.
import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceFixture } from "./fixtures/workspace.js";

test("template demo separates drafts from activation and resets without sending", async () => {
  const api = createWorkspaceFixture();
  const initial = await api.get("/api/agent/templates");
  const copy = { ...initial.draft, heading: "Synthetic heading" };
  const draft = await api.post("/api/agent/templates/draft", { json: { expectedVersion: 0, copy } });
  assert.notEqual(draft.active.heading, copy.heading);
  const preview = await api.post("/api/agent/templates/preview", { json: copy });
  assert.equal(preview.preview, true);
  assert.match(preview.html, /Synthetic heading/);
  const active = await api.post("/api/agent/templates/activate", { json: { expectedVersion: 1 } });
  assert.equal(active.active.heading, copy.heading);
  assert.equal((await createWorkspaceFixture().get("/api/agent/templates")).version, 0);
});

test("email type options keep invitation drafts and previews separate from traveller acknowledgements", async () => {
  const api = createWorkspaceFixture();
  const invitation = await api.get("/api/agent/templates/staff-invitation");
  const enquiry = await api.get("/api/agent/templates/enquiry-acknowledgement");
  assert.notEqual(invitation.draft.subject, enquiry.draft.subject);
  const copy = { ...invitation.draft, heading: "Synthetic staff invitation" };
  await api.post("/api/agent/templates/staff-invitation/draft", { json: { expectedVersion: 0, copy } });
  const preview = await api.post("/api/agent/templates/staff-invitation/preview", { json: copy });
  assert.match(preview.html, /Synthetic staff invitation/);
  assert.match(preview.text, /does not grant workspace access/);
  const approved = await api.post("/api/agent/templates/staff-invitation/activate", { json: { expectedVersion: 1 } });
  assert.equal(approved.active.heading, copy.heading);
  assert.deepEqual(await api.get("/api/agent/templates"), enquiry);
  assert.equal((await createWorkspaceFixture().get("/api/agent/templates/staff-invitation")).version, 0);
  await assert.rejects(api.get("/api/agent/templates/unknown"));
});

test("Drive demo imports once into an in-memory library and never connects to Google/R2", async () => {
  const api = createWorkspaceFixture();
  const folder = await api.get("/api/agent/media/drive");
  assert.equal(folder.items.length, 1);
  const input = { fileId: folder.items[0].id, version: "1", alt: "Synthetic photo", rights: "Generated demo fixture" };
  const first = await api.post("/api/agent/media/drive/import", { json: input });
  assert.equal(first.demo, true);
  assert.equal(first.unchanged, false);
  const repeat = await api.post("/api/agent/media/drive/import", { json: input });
  assert.equal(repeat.id, first.id);
  assert.equal(repeat.unchanged, true);
  assert.equal((await api.get("/api/agent/media")).items.length, 1);
  assert.equal((await createWorkspaceFixture().get("/api/agent/media")).items.length, 0);
});

test("Drive demo supports the current bounded batch-import contract", async () => {
  const api = createWorkspaceFixture();
  const folder = await api.get("/api/agent/media/drive");
  const input = { fileId: folder.items[0].id, version: "1", alt: "Synthetic batch photo" };
  const first = await api.post("/api/agent/media/drive/import-batch", { json: { items: [input] } });
  assert.equal(first.results[0].status, "imported");
  assert.equal(first.results[0].demo, true);
  const repeat = await api.post("/api/agent/media/drive/import-batch", { json: { items: [input] } });
  assert.equal(repeat.results[0].status, "unchanged");
  assert.equal(repeat.results[0].id, first.results[0].id);
  assert.equal((await api.get("/api/agent/media")).items.length, 1);
});

test("role fixtures expose the approved matrix and keep role changes synthetic",async()=>{
  const owner=createWorkspaceFixture(),admin=createWorkspaceFixture({role:'platform_admin'}),editor=createWorkspaceFixture({role:'editor'});
  assert.equal((await owner.get('/api/auth/session')).user.permissions.includes('staff.roles.manage'),false);
  assert.equal((await admin.get('/api/auth/session')).user.permissions.includes('staff.roles.manage'),true);
  assert.equal((await editor.get('/api/auth/session')).user.permissions.includes('audit.business.read'),false);
  const path='/api/agent/administration/staff/STAFF-100000000002/role',json={role:'owner',expectedRole:'editor',approvalReference:'DEMO-TEST'};
  await assert.rejects(owner.post(path,{json}),{status:403});
  await admin.post(path,{json});
  assert.equal((await admin.get('/api/agent/administration/staff')).items[0].role,'owner');
  assert.equal((await createWorkspaceFixture().get('/api/agent/administration/staff')).items[0].role,'editor');
  assert.equal((await admin.get('/api/agent/administration/activity')).items[0].approval_reference,'DEMO-TEST');
});

test("demo mutations stay in memory and unsupported actions cannot report success", async () => {
  const api = createWorkspaceFixture();
  const list = await api.get("/api/agent/inquiries");
  const item = list.items[0];
  assert.deepEqual(Object.keys(item.contact), ["name"]);
  assert.equal("details" in item, false);
  assert.equal("version" in item, false);
  const detail = await api.get(`/api/agent/inquiries/${item.id}`);
  assert.equal(detail.contact.email, "traveller@example.invalid");
  assert.equal(detail.details.destination, "Example destination");
  await api.post(`/api/agent/inquiries/${item.id}/status`, { json: { status: "closed", expectedVersion: 1 } });
  assert.equal((await api.get(`/api/agent/inquiries/${item.id}`)).status, "closed");
  assert.equal((await createWorkspaceFixture().get(`/api/agent/inquiries/${item.id}`)).status, "new");
  const page = await api.get("/api/agent/content/home");
  for (const slug of ["journal", "travel-tips", "travel-footprint", "how-it-works", "privacy", "terms", "cookies"]) {
    const draft = await api.get(`/api/agent/content/${slug}`);
    await api.post(`/api/agent/content/${slug}/draft`, { json: { expectedVersion: draft.version, body: { ...draft.body, heading: "Changed synthetic section" } } });
    assert.equal((await api.get(`/api/agent/content/${slug}`)).body.heading, "Changed synthetic section");
    assert.notEqual((await createWorkspaceFixture().get(`/api/agent/content/${slug}`)).body.heading, "Changed synthetic section");
  }
  await api.post("/api/agent/content/home/draft", { json: { expectedVersion: 1, body: { ...page.body, heading: "Changed fixture" } } });
  assert.equal((await api.get("/api/agent/content/home")).body.heading, "Changed fixture");
  for (const path of ["/api/agent/content/home/publish", "/api/agent/media/upload", "/api/agent/administration/staff"]) {
    await assert.rejects(api.post(path), /No action was performed/);
  }
  await api.post("/api/auth/logout");
  await assert.rejects(api.get("/api/auth/session"), { status: 401 });
});

test("the email catalogue is grouped, has one package template and keeps staff alerts read-only", async () => {
  const api = createWorkspaceFixture();
  const { items } = await api.get("/api/agent/templates/catalogue");
  assert.equal(items.some(item => item.context === "package"), false, "no per-package templates");
  assert.deepEqual([...new Set(items.map(item => item.group))], ["enquiries", "administration", "questionnaires", "proposals", "packs", "verification", "feedback"]);
  const base = "/api/agent/templates/proposal-client";
  const initial = await api.get(base);
  const copy = { ...initial.draft, ctaLabel: "See your proposal" };
  await api.post(base + "/draft", { json: { expectedVersion: 0, copy } });
  const activated = await api.post(base + "/activate", { json: { expectedVersion: 1 } });
  assert.equal(activated.active.ctaLabel, "See your proposal");
  const preview = await api.post(base + "/preview", { json: activated.active });
  assert.match(preview.text, /See your proposal/);
  assert.equal((await api.get("/api/agent/templates/staff-review")).editable, false);
  await assert.rejects(api.post("/api/agent/templates/staff-review/draft", { json: { expectedVersion: 0, copy: {} } }), /set by the system/);
  assert.match((await api.post("/api/agent/templates/enquiry-staff-notification/preview", { json: {} })).subject, /new enquiry/);
  const editor = createWorkspaceFixture({ role: "editor" });
  assert.equal((await editor.get("/api/agent/templates/catalogue")).items.some(item => item.slug === "staff-invitation"), false);
});

test("the demo conversion summary comes from the shared conversion rules", async () => {
  const api = createWorkspaceFixture();
  const summary = await api.get("/api/agent/travel-plans/TP-A10000000001/conversion");
  assert.deepEqual(summary.carried.travellers, ["Demo Traveller"]);
  assert.ok(summary.carried.sections.length > 0);
  assert.ok(Array.isArray(summary.outstanding));
});

test("feedback demo keeps editor, owner and publishing permissions apart", async () => {
  const editor = createWorkspaceFixture({ role: "editor" });
  const list = await editor.get("/api/agent/feedback?view=follow_up");
  assert.equal(list.total, 1);
  assert.equal((await editor.get("/api/agent/feedback/summary")).followUp, 1);
  const { settings } = await editor.get("/api/agent/feedback/settings");
  await assert.rejects(editor.post("/api/agent/feedback/settings", { json: { ...settings, expectedVersion: settings.version } }), { status: 403 });
  const awaiting = (await editor.get("/api/agent/feedback?view=awaiting_approval")).items[0];
  await assert.rejects(editor.post(`/api/agent/feedback/${awaiting.id}/review/publish`, { json: {} }), { status: 403 });
  await editor.post(`/api/agent/feedback/${list.items[0].id}/follow-ups`, { json: { status: "resolved", note: "Called and refunded." } });
  assert.equal((await editor.get("/api/agent/feedback?view=follow_up")).total, 0);
  const owner = createWorkspaceFixture();
  const before = (await owner.get("/api/agent/feedback/reviews")).reviews.length;
  await owner.post(`/api/agent/feedback/${awaiting.id}/review/publish`, { json: {} });
  const after = await owner.get("/api/agent/feedback/reviews");
  assert.equal(after.reviews.length, before + 1);
  assert.equal(after.reviews[0].source, "feedback");
  await assert.rejects(owner.post(`/api/agent/feedback/reviews/${after.reviews[0].key}/update`, { json: { fullReview: "Edited" } }), { status: 409 });
});

test("retention demo lets only Owners and Superadmins see and set holds", async () => {
  const editor = createWorkspaceFixture({ role: "editor" });
  await assert.rejects(editor.get("/api/agent/retention"), { status: 403 });
  const owner = createWorkspaceFixture();
  assert.equal((await owner.get("/api/agent/retention")).enabled, false);
  const enquiryId = "10000000-0000-4000-8000-000000000001";
  await assert.rejects(owner.post("/api/agent/retention/holds", { json: { type: "enquiry", id: enquiryId, hold: true } }), { status: 400 });
  const held = await owner.post("/api/agent/retention/holds", { json: { type: "enquiry", id: enquiryId, hold: true, reason: "Refund dispute" } });
  assert.equal(held.hold.reason, "Refund dispute");
  assert.equal((await owner.get(`/api/agent/inquiries/${enquiryId}`)).hold.reason, "Refund dispute");
  assert.deepEqual((await owner.get("/api/agent/retention")).holds.map(item => item.id), [enquiryId]);
  await owner.post("/api/agent/retention/holds", { json: { type: "enquiry", id: enquiryId, hold: false } });
  assert.equal((await owner.get("/api/agent/retention")).holds.length, 0);
});

test("demo proposals are for group enquiries; older solo proposals turn into travel plans", async () => {
  const api = createWorkspaceFixture({ interactivePreview: true });
  const [group, other] = (await api.get("/api/agent/inquiries")).items;
  assert.deepEqual([group.serviceId, other.serviceId], ["group", null]);
  const body = (await api.get("/api/agent/travel-plans/TP-A10000000001")).body;
  await assert.rejects(api.post("/api/agent/travel-plans", { json: { stage: "proposal", sourceKind: "enquiry", sourceId: other.id, body } }), { status: 409 });
  assert.equal((await api.post("/api/agent/travel-plans", { json: { stage: "pack", sourceKind: "enquiry", sourceId: other.id, body } })).stage, "pack");
  assert.equal((await api.post("/api/agent/travel-plans", { json: { stage: "proposal", sourceKind: "enquiry", sourceId: group.id, body } })).stage, "proposal");
  await assert.rejects(api.post("/api/agent/travel-plans/TP-A10000000001/turn-into-travel-plan", { json: { expectedVersion: 1 } }), { status: 409 });
  const turned = await api.post("/api/agent/travel-plans/TP-A10000000004/turn-into-travel-plan", { json: { expectedVersion: 1 } });
  assert.deepEqual([turned.stage, turned.status, turned.version, turned.approved_revision_id], ["pack", "draft", 2, null]);
});
