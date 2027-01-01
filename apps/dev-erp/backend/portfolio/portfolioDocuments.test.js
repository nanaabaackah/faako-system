import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { RESUME_MAX_BYTES, checkResumePdf, createPortfolioDocuments } from "./portfolioDocuments.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";
import { minimal } from "./portfolioTestContent.js";

const pdf = (body = "1 0 obj << >> endobj") => Buffer.from(`%PDF-1.7\n${body}\n%%EOF\n`, "latin1");

// A stand-in database holding one organisation's draft and documents.
const fakeDatabase = () => {
  const db = { draft: minimal(), document: null };
  const prisma = {
    portfolioContent: { findUnique: async () => (db.draft ? { draft: db.draft } : null) },
    portfolioDocument: {
      findUnique: async () => (db.document ? { ...db.document } : null),
      upsert: async ({ create, update }) => { db.document = { ...(db.document ? { ...db.document, ...update } : create), updatedAt: new Date("2027-01-02T10:00:00Z") }; return db.document; },
    },
    user: { findFirst: async ({ where }) => (where.id === 3 ? { fullName: "Ama Owusu" } : null) },
  };
  return { db, prisma };
};

test("only a real PDF up to 5 MB is accepted", () => {
  assert.equal(checkResumePdf(pdf()).length > 0, true);
  assert.throws(() => checkResumePdf(Buffer.alloc(0)), { status: 400 });
  assert.throws(() => checkResumePdf(Buffer.from("<html>not a pdf</html>")), { status: 415 });
  assert.throws(() => checkResumePdf(Buffer.from("%PDF-1.7 but never ends")), { status: 415 });
  assert.throws(() => checkResumePdf(Buffer.concat([pdf(), Buffer.alloc(RESUME_MAX_BYTES)])), { status: 413 });
});

test("an upload replaces the résumé PDF and warns once the résumé text changes", async () => {
  const { db, prisma } = fakeDatabase();
  const documents = createPortfolioDocuments({ prisma });
  assert.deepEqual(await documents.getResume(7), { document: null });

  const saved = await documents.saveResume({ organizationId: 7, userId: 3 }, pdf(), "Nana Resume (2027).pdf");
  assert.equal(saved.fileName, "Nana Resume (2027).pdf");
  let resume = (await documents.getResume(7)).document;
  assert.equal(resume.outdated, false);
  assert.equal(resume.uploadedBy, "Ama Owusu");
  assert.equal(resume.size, pdf().length);

  db.draft.resume.experience[0].highlights = ["Changed after the upload."];
  resume = (await documents.getResume(7)).document;
  assert.equal(resume.outdated, true);

  await documents.saveResume({ organizationId: 7, userId: 3 }, pdf("2 0 obj << >> endobj"), "weird/../name.exe");
  resume = (await documents.getResume(7)).document;
  assert.equal(resume.outdated, false);
  assert.equal(resume.fileName, "resume.pdf");
  assert.deepEqual((await documents.readResumeFile(7)).bytes, pdf("2 0 obj << >> endobj"));
});

test("a PDF cannot be uploaded before the site content is imported", async () => {
  const { db, prisma } = fakeDatabase();
  db.draft = null;
  await assert.rejects(createPortfolioDocuments({ prisma }).saveResume({ organizationId: 7, userId: 3 }, pdf(), "resume.pdf"), { status: 404 });
});

test("the upload route takes a raw PDF, refuses other files and oversized bodies, and audits uploads", async (t) => {
  const { prisma } = fakeDatabase();
  const audits = [];
  const app = express();
  const signedIn = (req, _res, next) => { req.user = { organizationId: 7, userId: 3 }; next(); };
  registerPortfolioRoutes(app, {
    authMiddleware: signedIn, requireAdmin: (_req, _res, next) => next(),
    portfolioDocuments: createPortfolioDocuments({ prisma }), auditAdminChange: async (_req, entry) => audits.push(entry),
  });
  const server = await new Promise((resolve) => { const listening = app.listen(0, "127.0.0.1", () => resolve(listening)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/portfolio/documents/resume`;
  const upload = (body, type = "application/pdf") => fetch(base, { method: "PUT", headers: { "Content-Type": type, "X-File-Name": "resume.pdf" }, body });

  const ok = await upload(pdf());
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).document.outdated, false);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "PORTFOLIO_RESUME_UPLOADED");

  assert.equal((await upload(Buffer.from("not a pdf"))).status, 415);
  assert.equal((await upload(pdf(), "application/octet-stream")).status, 415);
  assert.equal((await upload(Buffer.alloc(RESUME_MAX_BYTES + 10, 1))).status, 413);
  assert.equal(audits.length, 1);

  const file = await fetch(`${base}/file`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "application/pdf");
  assert.match(file.headers.get("content-disposition"), /^attachment; filename="resume\.pdf"$/);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), pdf());
});
