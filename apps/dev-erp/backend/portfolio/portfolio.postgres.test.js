import assert from "node:assert/strict";
import test from "node:test";
import prismaPkg from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { minimal } from "./portfolioTestContent.js";
import { createPortfolioStore } from "./portfolioStore.js";
import { createPortfolioDocuments } from "./portfolioDocuments.js";
import { createPortfolioPublishing, resolvePublishingConfig } from "./portfolioPublishing.js";
import { createPortfolioImages } from "./portfolioImages.js";
import sharp from "sharp";

const databaseUrl = process.env.DEV_ERP_TEST_DATABASE_URL || "";
if (databaseUrl) {
  const { hostname, pathname } = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname) || !/(?:^|[_-])(test|tmp|disposable)(?:$|[_-])/i.test(pathname.slice(1))) {
    throw new Error("DEV_ERP_TEST_DATABASE_URL must identify a disposable loopback test database.");
  }
}

// Expects a migrated, disposable database.
test("portfolio imports hold on disposable PostgreSQL", { skip: !databaseUrl, timeout: 60_000 }, async (t) => {
  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new prismaPkg.PrismaClient({ adapter: new PrismaPg(pool) });
  t.after(async () => { await prisma.$disconnect(); await pool.end(); });
  const tag = `portfolio-${Date.now()}`;
  const alpha = await prisma.organization.create({ data: { name: "alpha", slug: `${tag}-alpha` } });
  const beta = await prisma.organization.create({ data: { name: "beta", slug: `${tag}-beta` } });
  const store = createPortfolioStore({ prisma });

  await t.test("simultaneous imports store revision 1 exactly once", async () => {
    const results = await Promise.all([1, 2, 3].map(() => store.applyImport({ organizationId: alpha.id, userId: null }, minimal())));
    assert.deepEqual(results.map((item) => item.action).sort(), ["create", "unchanged", "unchanged"]);
    assert.equal(await prisma.portfolioRevision.count({ where: { organizationId: alpha.id } }), 1);
    const row = await prisma.portfolioContent.findUniqueOrThrow({ where: { organizationId: alpha.id } });
    assert.deepEqual(row.draft, minimal());
    assert.equal(row.revision, 1);
  });

  await t.test("a different draft is never overwritten", async () => {
    await prisma.portfolioContent.update({ where: { organizationId: alpha.id }, data: { checksum: "edited" } });
    await assert.rejects(store.applyImport({ organizationId: alpha.id, userId: null }, minimal()), { status: 409 });
    assert.equal(await prisma.portfolioRevision.count({ where: { organizationId: alpha.id } }), 1);
  });

  await t.test("simultaneous saves from one starting version keep exactly one", async () => {
    const gamma = await prisma.organization.create({ data: { name: "gamma", slug: `${tag}-gamma` } });
    await store.applyImport({ organizationId: gamma.id, userId: null }, minimal());
    const titled = (title) => { const content = minimal(); content.home.heroTitle = title; return content; };
    const results = await Promise.allSettled(["One", "Two", "Three"].map((title) => store.saveDraft({ organizationId: gamma.id, userId: null }, titled(title), 1)));
    assert.deepEqual(results.map((item) => item.status === "fulfilled" ? "saved" : item.reason.status).sort(), [409, 409, "saved"]);
    const row = await prisma.portfolioContent.findUniqueOrThrow({ where: { organizationId: gamma.id } });
    assert.equal(row.revision, 2);
    // A second save in the same session updates that session's version.
    await store.saveDraft({ organizationId: gamma.id, userId: null }, titled("Four"), 2);
    const versions = await prisma.portfolioRevision.findMany({ where: { organizationId: gamma.id }, orderBy: { revision: "asc" } });
    assert.deepEqual(versions.map((version) => [version.revision, version.source, version.content.home.heroTitle]), [[1, "IMPORT", "Hi"], [3, "EDIT", "Four"]]);
    assert.ok(versions[1].updatedAt >= versions[1].createdAt);
  });

  await t.test("the résumé PDF keeps its exact bytes, one per organisation", async () => {
    const documents = createPortfolioDocuments({ prisma });
    const bytes = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from([0, 255, 128, 10, 13]), Buffer.from("\n%%EOF\n")]);
    await documents.saveResume({ organizationId: alpha.id, userId: null }, bytes, "first.pdf");
    await documents.saveResume({ organizationId: alpha.id, userId: null }, Buffer.concat([bytes, Buffer.from(" ")]), "second.pdf");
    assert.equal(await prisma.portfolioDocument.count({ where: { organizationId: alpha.id } }), 1);
    const stored = await documents.readResumeFile(alpha.id);
    assert.equal(stored.fileName, "second.pdf");
    assert.deepEqual(stored.bytes, Buffer.concat([bytes, Buffer.from(" ")]));
    assert.equal((await documents.getResume(alpha.id)).document.outdated, false);
  });

  await t.test("the build gets the newest snapshot for its target, with its résumé PDF", async () => {
    const hook = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/abc-123";
    const config = resolvePublishingConfig({ PORTFOLIO_ORGANIZATION_SLUG: alpha.slug, PORTFOLIO_DEPLOY_HOOK_LIVE: hook, PORTFOLIO_DEPLOY_HOOK_PREVIEW: hook, PORTFOLIO_BUILD_TOKEN: "secret" });
    const publishing = createPortfolioPublishing({ prisma, config, fetchImpl: async () => ({ ok: true, status: 200 }) });
    const { revision } = await prisma.portfolioContent.findUniqueOrThrow({ where: { organizationId: alpha.id } });
    await prisma.portfolioContent.update({ where: { organizationId: alpha.id }, data: { checksum: "x" } });
    const first = await publishing.publish({ organizationId: alpha.id, userId: null }, "live", revision);
    await publishing.publish({ organizationId: alpha.id, userId: null }, "preview", revision);
    const again = await publishing.republish({ organizationId: alpha.id, userId: null }, first.id);
    const live = await publishing.latestForBuild("live", "secret");
    assert.equal(live.id, again.id);
    assert.equal(live.restoredFromId, first.id);
    assert.equal(live.hookStatus, "SENT");
    assert.ok(Buffer.from(live.resumePdf).subarray(0, 5).equals(Buffer.from("%PDF-")));
    assert.equal((await publishing.latestForBuild("preview", "secret")).target, "PREVIEW");
    await assert.rejects(publishing.publish({ organizationId: beta.id, userId: null }, "live", 1), { status: 403 });
  });

  await t.test("uploaded images are stored once, published with their list, and kept while used", async () => {
    const images = createPortfolioImages({ prisma });
    const photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#336699" } }).jpeg().toBuffer();
    const results = await Promise.all([1, 2, 3].map(() => images.save({ organizationId: alpha.id, userId: null }, photo, "Team photo.jpg")));
    assert.equal(results.filter((item) => item.created).length, 1);
    assert.equal(await prisma.portfolioImage.count({ where: { organizationId: alpha.id } }), 1);
    const { image } = results[0];
    const stored = await images.read(alpha.id, image.id);
    assert.equal((await sharp(stored).metadata()).format, "webp");
    assert.equal((await images.list(beta.id)).images.length, 0);

    const hook = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/abc-123";
    const config = resolvePublishingConfig({ PORTFOLIO_ORGANIZATION_SLUG: alpha.slug, PORTFOLIO_DEPLOY_HOOK_LIVE: hook, PORTFOLIO_BUILD_TOKEN: "secret" });
    const publishing = createPortfolioPublishing({ prisma, config, fetchImpl: async () => ({ ok: true, status: 200 }), portfolioImages: images });
    const draftRow = await prisma.portfolioContent.findUniqueOrThrow({ where: { organizationId: alpha.id } });
    const content = structuredClone(draftRow.draft);
    content.home.portraitImage = image.path;
    await prisma.portfolioContent.update({ where: { organizationId: alpha.id }, data: { draft: content } });
    await publishing.publish({ organizationId: alpha.id, userId: null }, "live", draftRow.revision);
    const live = await publishing.latestForBuild("live", "secret");
    assert.deepEqual(live.images, [{ path: image.path, checksum: image.checksum }]);
    assert.deepEqual(await publishing.imageForBuild("live", "secret", image.path), stored);

    await assert.rejects(images.remove(alpha.id, image.id), { status: 409, message: /draft uses/ });
    await prisma.portfolioContent.update({ where: { organizationId: alpha.id }, data: { draft: draftRow.draft } });
    await assert.rejects(images.remove(alpha.id, image.id), { status: 409, message: /publication uses/ });
  });

  await t.test("each organisation has its own draft", async () => {
    assert.equal((await store.get(beta.id)).content, null);
    assert.equal((await store.applyImport({ organizationId: beta.id, userId: null }, minimal())).action, "create");
    await assert.rejects(prisma.portfolioRevision.create({ data: { organizationId: beta.id, revision: 1, content: {}, checksum: "x", source: "IMPORT" } }), /Unique constraint/i);
  });
});
