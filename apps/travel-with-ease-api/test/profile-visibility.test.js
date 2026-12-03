import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { prepareProfilePhoto, profileDto, profileSchema, sessionUserDto } from "../src/auth/profile.js";
import { PublicationRepository } from "../src/content/publication.js";
import { ContentRepository } from "../src/content/repository.js";
import { readActivity } from "../src/auth/activity.js";

const userId = "10000000-0000-4000-8000-000000000001";
const organisationId = "20000000-0000-4000-8000-000000000001";

test("staff profiles validate bounded business fields and session responses hide internal identity", () => {
  assert.deepEqual(profileSchema.parse({
    firstName: " Nana ", lastName: " Ackah ", preferredName: " Nana ", telephone: " +233 20 000 0000 ", appearance: "dark",
  }), { firstName: "Nana", lastName: "Ackah", preferredName: "Nana", telephone: "+233 20 000 0000", appearance: "dark" });
  assert.throws(() => profileSchema.parse({ firstName: "", lastName: "", preferredName: "", telephone: "not-a-number", appearance: "system" }));
  assert.throws(() => profileSchema.parse({ firstName: "", lastName: "", preferredName: "", telephone: "", appearance: "system", role: "owner" }));

  const profile = profileDto({ user_id: userId, first_name: "Nana", last_name: "Ackah", appearance: "light" }, "nana@example.test");
  assert.equal(profile.reference, "STAFF-100000000000");
  assert.equal(profile.displayName, "Nana Ackah");
  const base = { id: userId, organisationId, reference: profile.reference, role: "owner", permissions: [], email: "nana@example.test", emailVerified: true, ...profile };
  const owner = sessionUserDto(base);
  assert.equal(owner.displayName, "Nana Ackah");
  assert.equal(Object.hasOwn(owner, "id"), false);
  assert.equal(Object.hasOwn(owner, "organisationId"), false);
  assert.equal(Object.hasOwn(owner, "technicalDetails"), false);
  assert.deepEqual(sessionUserDto({ ...base, role: "platform_admin" }).technicalDetails, { userId, organisationId });
});

test("profile photographs are decoded, normalized to private WebP and reject unsafe input", async () => {
  const source = await sharp({ create: { width: 800, height: 500, channels: 3, background: "#c89f62" } }).png().toBuffer();
  const output = await prepareProfilePhoto(source, "image/png");
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.ok(output.length <= 512 * 1024);
  await assert.rejects(prepareProfilePhoto(Buffer.from("not an image"), "image/png"), { status: 400 });
  await assert.rejects(prepareProfilePhoto(Buffer.from("<svg/>"), "image/svg+xml"), { status: 400 });
  await assert.rejects(prepareProfilePhoto(Buffer.alloc(3 * 1024 * 1024 + 1), "image/png"), { status: 413 });
});

test("publication, revision and activity APIs disclose technical identifiers only to technical administrators", async () => {
  const createdAt = new Date("2026-12-03T10:00:00.000Z");
  const publicationRow = {
    id: userId, status: "live", attempts: 1, source_sha: "a".repeat(40), deployment_id: "deploy-private",
    created_at: createdAt, completed_at: createdAt, last_error: null, environment: "staging", requested_by: userId,
    recovery_deployment_id: null, target: { page: "home", version: 3 }, trigger_type: "cms", schema_version: 1,
    can_cancel: false, needs_reconciliation: false,
  };
  const publication = new PublicationRepository({ query: async () => ({ rows: [publicationRow] }) }, { organisationId, environment: "staging", sourceSha: "a".repeat(40) });
  const ownerJobs = await publication.list({ role: "owner" });
  assert.equal(ownerJobs[0].reference, "PUB-20261203-100000000000");
  assert.equal(Object.hasOwn(ownerJobs[0], "technicalDetails"), false);
  assert.equal(JSON.stringify(ownerJobs).includes("deploy-private"), false);
  assert.equal((await publication.list({ role: "platform_admin" }))[0].technicalDetails.sourceSha, "a".repeat(40));

  const revisionRow = { id: userId, version: 3, editor_id: userId, created_at: createdAt, preferred_name: "Nana", first_name: "", last_name: "" };
  const content = new ContentRepository({ query: async () => ({ rows: [revisionRow] }) }, organisationId);
  const ownerHistory = await content.history("home", { role: "owner" });
  assert.equal(ownerHistory[0].reference, "REV-20261203-100000000000");
  assert.equal(ownerHistory[0].actorName, "Nana");
  assert.equal(Object.hasOwn(ownerHistory[0], "technicalDetails"), false);
  assert.equal((await content.history("home", { role: "platform_admin" }))[0].technicalDetails.editorId, userId);

  const auditRow = {
    id: userId, action: "content.saved", actor_id: userId, record_id: userId, request_id: "private-request",
    created_at: createdAt, cursor_time: "2026-12-03T10:00:00.000000Z", cursor_tie: "a".repeat(32),
    user_id: null, previous_role: null, next_role: null, approval_reference: null,
    actor_preferred_name: "Nana", actor_first_name: null, actor_last_name: null,
    target_preferred_name: null, target_first_name: null, target_last_name: null,
  };
  const service = { organisationId, pool: { query: async () => ({ rows: [auditRow] }) }, actor: async (_pool, actor) => actor };
  const ownerActivity = await readActivity(service, { id:userId, role: "owner", organisationId }, { category: "all" });
  assert.equal(ownerActivity.items[0].actorName, "Nana");
  assert.equal(JSON.stringify(ownerActivity).includes("private-request"), false);
  const technicalActivity = await readActivity(service, { id:userId, role: "platform_admin", organisationId }, { category: "all" });
  assert.equal(technicalActivity.items[0].technicalDetails.requestId, "private-request");
});
