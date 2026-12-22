import test from "node:test";
import assert from "node:assert/strict";
import {
  PublicationRepository,
  manifestDigest,
  reconcileApprovedBaseline,
} from "../src/content/publication.js";
import { verifyPublishedMarker } from "../src/content/artifact.js";
import { approvedEditorCopy } from "@faako/validation";
import approved from "../../travel-with-ease-web/content/approved-public-release.json" with { type: "json" };

test("publication digest is stable across PostgreSQL jsonb key ordering", () => {
  assert.equal(
    manifestDigest({ b: { z: 1, a: 2 }, a: [1, 2] }),
    manifestDigest({ a: [1, 2], b: { a: 2, z: 1 } }),
  );
  assert.notEqual(manifestDigest({ a: [1, 2] }), manifestDigest({ a: [2, 1] }));
});
test("publication serialization is transaction-scoped and tenant/environment-bound without broader grants", async () => {
  const calls = [];
  const client = { query: async (...args) => calls.push(args) };
  for (const environment of ["staging", "production"]) {
    for (const organisationId of ["tenant-a", "tenant-b"]) {
      await new PublicationRepository(null, {
        environment,
        organisationId,
      }).lockOrganisation(client);
    }
  }
  assert.ok(
    calls.every(
      ([sql]) =>
        sql === "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    ),
  );
  assert.equal(new Set(calls.map(([, params]) => params[0])).size, 4);
  assert.doesNotMatch(JSON.stringify(calls), /FOR UPDATE|GRANT/);
});

test("whole-website publication snapshots every saved draft atomically and reports the included sections", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const actor = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", organisationId };
  const editorPages = Object.fromEntries(["home", "about", "terms"].map(slug => [slug, approvedEditorCopy(approved.pages[slug])]));
  const rows = [
    { id: "home-id", slug: "home", version: 2, draft_revision_id: "home-draft", published_revision_id: "home-live", published_body: editorPages.home, publication_initialized: true },
    { id: "about-id", slug: "about", version: 3, draft_revision_id: "about-draft", published_revision_id: "about-live", published_body: editorPages.about, publication_initialized: true },
    { id: "terms-id", slug: "terms", version: 1, draft_revision_id: "terms-live", published_revision_id: "terms-live", published_body: editorPages.terms, publication_initialized: true },
  ];
  const revisionBodies = {
    "home-draft": { ...editorPages.home, heading: "Saved home" },
    "about-draft": { ...editorPages.about, heading: "Saved about" },
  };
  let manifest;
  const client = {
    async query(sql, params = []) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rowCount: 0, rows: [] };
      if (sql.includes("pg_advisory_xact_lock")) return { rowCount: 1, rows: [{}] };
      if (sql.includes("status IN ('pending'")) return { rowCount: 0, rows: [] };
      if (sql.includes("FROM twe.content_items")) return { rowCount: rows.length, rows };
      if (sql.includes("FROM twe.content_revisions")) return { rowCount: 1, rows: [{ body: revisionBodies[params[2]] }] };
      if (sql.includes("status='live'")) return { rowCount: 0, rows: [] };
      if (sql.includes("INSERT INTO twe.publication_jobs")) { manifest = params[3]; return { rowCount: 1, rows: [] }; }
      if (sql.includes("INSERT INTO twe.audit_records")) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const repository = new PublicationRepository(
    { connect: async () => client },
    { organisationId, environment: "staging", sourceSha: "a".repeat(40) },
  );
  await repository.enqueue("home", 2, false, actor, "publish-all");
  assert.equal(manifest.target.page, "website");
  assert.equal(manifest.target.scope, "all_saved_drafts");
  assert.deepEqual(manifest.target.included.map(item => item.slug), ["home", "about"]);
  assert.deepEqual(Object.fromEntries(manifest.pages.map(item => [item.slug, item.revisionId])), {
    home: "home-draft",
    about: "about-draft",
    terms: "terms-live",
  });
  assert.equal(manifest.pages.find(item => item.slug === "home").body.heading, "Saved home");
  assert.equal(manifest.pages.find(item => item.slug === "about").body.heading, "Saved about");
});
test("publication acknowledgement verifies exact origin and deployment marker", async () => {
  const marker = {
    jobId: "synthetic",
    sourceSha: "a".repeat(40),
    digest: "b".repeat(64),
  };
  const fetcher = async (url, options) => {
    assert.equal(
      url.href,
      "https://stage.example.invalid/twe-publication.json",
    );
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    return { ok: true, json: async () => marker };
  };
  await verifyPublishedMarker("https://stage.example.invalid", marker, fetcher);
  await assert.rejects(
    verifyPublishedMarker("http://stage.example.invalid", marker, fetcher),
  );
  await assert.rejects(
    verifyPublishedMarker(
      "https://stage.example.invalid/path",
      marker,
      fetcher,
    ),
  );
  await assert.rejects(
    verifyPublishedMarker(
      "https://stage.example.invalid",
      { ...marker, digest: "wrong" },
      fetcher,
    ),
  );
  await assert.rejects(
    verifyPublishedMarker(
      "https://stage.example.invalid",
      marker,
      async () => ({ ok: false }),
    ),
  );
});

test("stale unclaimed publication can be cancelled with an atomic audit entry", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const statements = [];
  let released = false;
  const client = {
    query: async (sql, params) => {
      statements.push({ sql, params });
      if (sql.includes("UPDATE twe.publication_jobs")) return { rowCount: 1, rows: [{ id: jobId, status: "failed" }] };
      return { rowCount: 0, rows: [] };
    },
    release: () => { released = true; },
  };
  const repo = new PublicationRepository({ connect: async () => client }, { organisationId, environment: "staging" });
  const cancelled = await repo.cancelPending(jobId, { id: organisationId, organisationId }, "cancel-stale-20261118");
  assert.deepEqual(cancelled, { id: jobId, status: "cancelled" });
  assert.equal(statements[0].sql, "BEGIN");
  const update = statements.find(({ sql }) => sql.includes("UPDATE twe.publication_jobs"));
  assert.match(update.sql, /status = 'pending'/);
  assert.match(update.sql, /created_at <= now\(\) - interval '30 minutes'/);
  assert.match(update.sql, /last_error = 'cancelled_by_operator'/);
  assert.deepEqual(update.params, [jobId, organisationId, "staging"]);
  const audit = statements.find(({ sql }) => sql.includes("INSERT INTO twe.audit_records"));
  assert.ok(audit, "cancel must create an immutable audit entry");
  assert.ok(audit.params.includes("content.publication_cancelled"));
  assert.equal(statements.at(-1).sql, "COMMIT");
  assert.equal(released, true);
});
test("claimed, fresh and cross-organisation jobs cannot be cancelled", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const statements = [];
  const client = {
    query: async (sql) => {
      statements.push(sql);
      return { rowCount: 0, rows: [] };
    },
    release: () => {},
  };
  const repo = new PublicationRepository({ connect: async () => client }, { organisationId, environment: "staging" });
  await assert.rejects(repo.cancelPending(jobId, { id: organisationId, organisationId: "other-org" }, "no-access"), { status: 403 });
  assert.equal(statements.length, 0);
  await assert.rejects(repo.cancelPending(jobId, { id: organisationId, organisationId }, "in-flight"), { status: 409 });
  assert.ok(statements.includes("ROLLBACK"));
  assert.equal(statements.some(sql => sql.includes("INSERT INTO twe.audit_records")), false);
});

test("a new deployed source queues one code release from the last verified content snapshot", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const sourceSha = "b".repeat(40);
  const previous = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", source_sha: "a".repeat(40), manifest: { version: 1, pages: [{ slug: "home", body: { heading: "Published" } }] } };
  const statements = [];
  const client = { query: async (sql, params) => {
    statements.push({ sql, params });
    if (sql.includes("status IN ('pending','building'")) return { rowCount: 0, rows: [] };
    if (sql.includes("status='live'")) return { rowCount: 1, rows: [previous] };
    if (sql.includes("manifest->>'triggerType'='code_release'")) return { rowCount: 0, rows: [] };
    return { rowCount: 1, rows: [] };
  }, release() {} };
  const repository = new PublicationRepository({ connect: async () => client }, { organisationId, environment: "staging", sourceSha });
  const result = await repository.coordinateSource();
  assert.equal(result.status, "queued");
  const insert = statements.find(({ sql }) => sql.includes("INSERT INTO twe.publication_jobs"));
  assert.equal(insert.params[4], sourceSha);
  assert.equal(insert.params[3].triggerType, "code_release");
  assert.deepEqual(insert.params[3].pages, previous.manifest.pages);
  assert.ok(insert.params[3].baseline.home);
  assert.ok(statements.some(({ sql, params }) => sql.includes("INSERT INTO twe.audit_records") && params.includes("content.code_release_requested")));
});

test("a pending CMS release is rebased onto newly deployed code without losing its snapshot", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const sourceSha = "c".repeat(40);
  const pending = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "pending", source_sha: "a".repeat(40), requested_by: null, manifest: { version: 1, triggerType: "cms_publication", pages: [{ slug: "footer", body: { heading: "Client footer" } }] } };
  const statements = [];
  const client = { query: async (sql, params) => {
    statements.push({ sql, params });
    if (sql.includes("status IN ('pending','building'")) return { rowCount: 1, rows: [pending] };
    return { rowCount: 1, rows: [] };
  }, release() {} };
  const repository = new PublicationRepository({ connect: async () => client }, { organisationId, environment: "staging", sourceSha });
  const result = await repository.coordinateSource();
  assert.equal(result.status, "queued");
  const insert = statements.find(({ sql }) => sql.includes("INSERT INTO twe.publication_jobs"));
  assert.equal(insert.params[3].triggerType, "coordinated_release");
  assert.deepEqual(insert.params[3].pages, pending.manifest.pages);
  assert.ok(statements.some(({ sql }) => sql.includes("superseded_by_code_release")));
});

test("a build stopped mid-way is replaced with its snapshot, even on the same source", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const sourceSha = "c".repeat(40);
  const stopped = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "building", abandoned: true, source_sha: sourceSha, requested_by: null,
    manifest: { version: 1, triggerType: "code_release", pages: [{ slug: "home", body: { heading: "Published" } }] } };
  const run = async (row, updated = 1) => {
    const statements = [];
    const client = { query: async (sql, params) => {
      statements.push({ sql, params });
      if (sql.includes("status IN ('pending','building'")) return { rowCount: 1, rows: [row] };
      if (sql.includes("abandoned_build")) return { rowCount: updated, rows: [] };
      return { rowCount: 1, rows: [] };
    }, release() {} };
    const repository = new PublicationRepository({ connect: async () => client }, { organisationId, environment: "staging", sourceSha });
    return { result: await repository.coordinateSource(), statements };
  };
  const { result, statements } = await run(stopped);
  assert.equal(result.status, "queued");
  const insert = statements.find(({ sql }) => sql.includes("INSERT INTO twe.publication_jobs"));
  assert.equal(insert.params[4], sourceSha);
  assert.equal(insert.params[3].supersedes, stopped.id);
  assert.deepEqual(insert.params[3].pages, stopped.manifest.pages);
  assert.equal((await run({ ...stopped, abandoned: false })).result.status, "unchanged", "A build that is still running is left alone");
  const raced = await run(stopped, 0);
  assert.equal(raced.result.status, "unchanged", "Another worker already replaced it");
  assert.equal(raced.statements.some(({ sql }) => sql.includes("INSERT INTO twe.publication_jobs")), false);
});

function preDrivePolicyBaseline() {
  const baseline = structuredClone(approved.pages);
  baseline.terms.entries = baseline.terms.entries.filter(entry => entry.heading !== "Google Drive media connection");
  baseline.privacy.entries = baseline.privacy.entries.filter(entry => ![
    "Google Drive media access", "How Google Drive information is used and stored",
    "Google Drive retention, deletion and control", "Google API Limited Use",
  ].includes(entry.heading));
  baseline.privacy.entries.find(entry => entry.heading === "Providers and communications").text = "Cloudflare and Railway provide hosting, storage or security; Resend handles operational email; Google supports optional analytics, search reporting and approved media-source operations. Production enquiry acknowledgements copy notifications@travelwitheasegh.com so the team can respond. WhatsApp, Instagram and TikTok links open third-party services with their own terms. Provider processing can take place outside Ghana.";
  baseline.privacy.entries.find(entry => entry.heading === "Effective date").text = "1 November 2026. Material changes to this notice will be reflected here.";
  return baseline;
}

test("reviewed Drive policy baseline reconciliation preserves CMS overrides and rejects conflicts", () => {
  const old = preDrivePolicyBaseline();
  assert.equal(manifestDigest(old), "2604e3a43f111d8005760b51245c3df219f0b51059301698af90548f786dcd8b");
  assert.equal(manifestDigest(approved.pages), "ed576c7ddb89514395fc14bb67daba9f28ab71aed37c29de078a4a93f61c3814");
  const overrides = [{ slug: "home", body: { heading: "Client edit" } },
    { slug: "privacy", body: { ...approvedEditorCopy(approved.pages.privacy), heading: "Client privacy heading" } }];
  const before = structuredClone(overrides);
  assert.deepEqual(reconcileApprovedBaseline(old, overrides), approved.pages);
  assert.deepEqual(overrides, before);
  assert.deepEqual(reconcileApprovedBaseline(approved.pages, overrides), approved.pages);
  const unrelated = structuredClone(old);
  unrelated.home.heading = "Different historical baseline";
  assert.deepEqual(reconcileApprovedBaseline(unrelated, overrides), unrelated);
  assert.throws(() => reconcileApprovedBaseline(old, [{slug:"terms",body:null}]), /Review the published Terms/);
  assert.throws(() => reconcileApprovedBaseline(old, [{slug:"privacy",body:approvedEditorCopy(old.privacy)}]), /Review the published Terms/);
});

test("automatic code release queues the reviewed legal baseline without rewriting prior manifests", async () => {
  const organisationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const old = preDrivePolicyBaseline();
  const previous = {id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",source_sha:"a".repeat(40),
    manifest:{version:1,schemaVersion:2,baseline:old,pages:[{slug:"home",body:{heading:"Published client edit"}}]}};
  const before = structuredClone(previous);
  const statements = [];
  const client = {query:async(sql,params)=>{
    statements.push({sql,params});
    if(sql.includes("status IN ('pending','building'")) return {rowCount:0,rows:[]};
    if(sql.includes("status='live'")) return {rowCount:1,rows:[previous]};
    if(sql.includes("manifest->>'triggerType'='code_release'")) return {rowCount:0,rows:[]};
    return {rowCount:1,rows:[]};
  },release(){}};
  const repository = new PublicationRepository({connect:async()=>client},{organisationId,environment:"staging",sourceSha:"b".repeat(40)});
  assert.equal((await repository.coordinateSource()).status,"queued");
  const insert = statements.find(({sql})=>sql.includes("INSERT INTO twe.publication_jobs"));
  assert.deepEqual(insert.params[3].baseline,approved.pages);
  assert.deepEqual(insert.params[3].pages,previous.manifest.pages);
  assert.deepEqual(previous,before);
});
