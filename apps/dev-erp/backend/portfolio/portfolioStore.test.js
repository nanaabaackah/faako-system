import assert from "node:assert/strict";
import test from "node:test";
import { PORTFOLIO_STATIC_PAGES } from "@faako/validation/portfolio-content";
import { createPortfolioStore, fetchSiteContent, portfolioChecksum, resolvePortfolioSiteUrl } from "./portfolioStore.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";

// A small valid document, the same shape as the site's published content.
const seo = (path) => ({ title: "A page", description: "What the page covers.", path });
const minimal = () => ({
  version: 1,
  home: {
    heroTitle: "Hi", heroSubtitle: "Engineer", blurbTitle: "About me", blurbBody: "What I do.", portraitImage: "/imgs/me.jpg",
    experienceStart: { year: 2022, monthIndex: 8 }, statsHeadline: "Results", statsIntro: "How I measure.",
    stats: [{ dynamicValue: "experience", label: "Years" }, { value: "80%", label: "Automation" }],
    services: [{ number: "01", title: "ERP", description: "Systems.", icon: "HiOutlineMap" }],
    experience: [{ company: "Acme", role: "Analyst", summary: "Work.", date: "2026 - Present" }],
    skills: [{ label: "React", icon: "SiReact" }],
    projects: [{ title: "Odoo", summary: "ERP.", stack: "Python", category: "ERP", href: "/projects/odoo", image: "/imgs/odoo.png", cta: "View" }],
  },
  about: {
    services: ["Analysis"], stackColumns: [["React"]], blogPosts: ["A post"], projects: [{ label: "Odoo", href: "/projects/odoo" }],
    skills: ["Mapping"], certificates: ["React"], education: ["Trent"],
    clarity: { leftLines: ["Blah"], rightTop: "What", rightBottom: "means", centerLine: ["Simple"] },
    rows: [{ label: "Bio", content: "Short bio." }, { label: "Skills", contentList: "skills", contentType: "list" }],
  },
  resume: {
    stats: [{ value: "5", label: "Years" }],
    experience: [{ role: "Analyst", company: "Acme", meta: "2026", highlights: ["Did things."] }],
    projectHighlights: [{ name: "Odoo", summary: "ERP.", stack: "Python", href: "https://example.com", image: "/imgs/odoo.png", external: true }],
    skillGroups: [{ title: "Tools", items: ["Figma"] }], certifications: ["React"], meta: [{ label: "Location", value: "Accra" }],
  },
  projectsPage: { projects: [{ title: "Odoo", summary: "ERP.", impact: "Faster.", stack: "Python", track: "ERP", badge: "Live", href: "/projects/odoo", image: "/imgs/odoo.png", cta: "View" }] },
  contact: { email: "hello@example.com", links: [{ href: "mailto:hello@example.com", label: "Email", icon: "SiGmail" }], focusAreas: ["ERP"] },
  caseStudies: [{
    slug: "odoo", seo: seo("/projects/odoo"), eyebrow: "Case study", title: "Odoo", summary: "ERP.", heroImage: "/imgs/odoo.png",
    supportingImages: [], discoveryImage: "/imgs/odoo.png", pills: ["ERP"], heroFacts: [], atAGlance: [], stats: [], challenges: [],
    storefrontShowcase: { label: "ERP", headline: "Headline", paragraphs: ["Text."], image: "/imgs/odoo.png" },
    sections: [{ id: "problem", title: "Problem", image: "/imgs/odoo.png", list: ["One."] }],
    actions: [{ label: "Contact", href: "/contact" }],
    diagrams: [{ id: "flow", type: "architecture", title: "Flow", caption: "How it fits.", ariaLabel: "Flow", nodes: [{ id: "a", label: "A", tone: "base" }, { id: "b", label: "B", tone: "light" }], edges: [{ from: "a", to: "b", label: "uses" }] }],
  }],
  articles: {
    featured: { title: "Notes", summary: "Notes.", date: "2026", readTime: "3 min", tags: ["ERP"], highlights: ["One"] },
    cards: [{ title: "Odoo", date: "2026", readTime: "3 min", image: "/imgs/odoo.png", summary: "ERP.", takeaways: ["One"], tags: ["ERP"], cta: { label: "Read", href: "/blog/odoo-notes" } }],
    quickNotes: ["A note"], readingList: [{ title: "A book", source: "Someone", href: "https://example.com/book" }],
  },
  articlePages: [{ slug: "odoo-notes", seo: seo("/blog/odoo-notes"), eyebrow: "Article", title: "Odoo notes", summary: "Notes.", tags: ["ERP"], quickFacts: [], sections: [{ id: "intro", title: "Intro", list: ["One."] }] }],
  pageSeo: Object.fromEntries(PORTFOLIO_STATIC_PAGES.map((page) => [page, { title: `Page ${page}`, description: "What the page covers." }])),
});


const jsonResponse = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});

// A stand-in database holding one organisation's portfolio rows.
const fakeDatabase = () => {
  const db = { content: null, revisions: [], locks: 0 };
  const tx = {
    $queryRaw: async () => { db.locks += 1; return [{ id: 7 }]; },
    portfolioContent: {
      findUnique: async ({ where }) => (db.content?.organizationId === where.organizationId ? db.content : null),
      create: async ({ data }) => { db.content = { ...data, updatedAt: new Date() }; return db.content; },
    },
    portfolioRevision: { create: async ({ data }) => { db.revisions.push(data); return data; } },
  };
  return { db, prisma: { ...tx, $transaction: async (work) => work(tx) } };
};

test("the checksum ignores key order but not content", () => {
  assert.equal(portfolioChecksum({ a: 1, b: [1, { c: 2, d: 3 }] }), portfolioChecksum({ b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.notEqual(portfolioChecksum({ a: 1 }), portfolioChecksum({ a: 2 }));
});

test("the site address comes from configuration and must use https, or http for a local site", () => {
  assert.equal(resolvePortfolioSiteUrl(undefined), "https://nanaabaackah.com");
  assert.equal(resolvePortfolioSiteUrl("https://preview.example.com/"), "https://preview.example.com");
  assert.equal(resolvePortfolioSiteUrl("http://localhost:4321"), "http://localhost:4321");
  assert.throws(() => resolvePortfolioSiteUrl("http://example.com"), /must use https/);
  assert.throws(() => resolvePortfolioSiteUrl("not a url"), /not a valid address/);
});

test("reading the site checks the response, its size and the content format", async () => {
  const siteUrl = "https://site.example";
  let requested;
  const content = await fetchSiteContent({ siteUrl, fetchImpl: async (url, options) => { requested = { url, options }; return jsonResponse(minimal()); } });
  assert.deepEqual(content, minimal());
  assert.equal(requested.url, "https://site.example/portfolio-content.json");
  assert.equal(requested.options.redirect, "error");

  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => { throw new Error("offline"); } }), { status: 502, message: /could not be reached/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("", { status: 404 }) }), { status: 502, message: /answered 404/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("{oops") }), { status: 502, message: /not valid JSON/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("{}", { headers: { "content-length": String(3 * 1024 * 1024) } }) }), { status: 502, message: /larger than expected/ });
  const broken = minimal();
  broken.home.portraitImage = "https://elsewhere.example/me.jpg";
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse(broken) }), (error) => {
    assert.equal(error.status, 422);
    assert.ok(error.issues.some((item) => item.path === "home.portraitImage"));
    return true;
  });
});

test("an import creates revision 1 once, then changes nothing", async () => {
  const { db, prisma } = fakeDatabase();
  const store = createPortfolioStore({ prisma });
  assert.equal((await store.planImport(7, minimal())).action, "create");
  assert.equal(db.revisions.length, 0, "planning writes nothing");

  const first = await store.applyImport({ organizationId: 7, userId: 3 }, minimal());
  assert.equal(first.action, "create");
  assert.equal(first.revision, 1);
  assert.equal(db.locks, 1);
  assert.deepEqual(db.revisions.map((row) => [row.revision, row.source, row.createdById]), [[1, "IMPORT", 3]]);
  assert.equal(db.content.checksum, portfolioChecksum(minimal()));

  assert.equal((await store.planImport(7, minimal())).action, "unchanged");
  assert.equal((await store.applyImport({ organizationId: 7, userId: 3 }, minimal())).action, "unchanged");
  assert.equal(db.revisions.length, 1);
  const stored = await store.get(7);
  assert.equal(stored.revision, 1);
  assert.equal(stored.summary.caseStudies, 1);
});

test("an import never overwrites a draft that differs from the site", async () => {
  const { db, prisma } = fakeDatabase();
  const store = createPortfolioStore({ prisma });
  await store.applyImport({ organizationId: 7, userId: 3 }, minimal());
  const edited = minimal();
  edited.home.heroTitle = "Edited";
  assert.equal((await store.planImport(7, edited)).action, "conflict");
  await assert.rejects(store.applyImport({ organizationId: 7, userId: 3 }, edited), { status: 409 });
  assert.equal(db.revisions.length, 1);
  assert.equal(db.content.draft.home.heroTitle, "Hi");
});

test("the import route previews first, stores on request, and audits only a real import", async () => {
  const routes = {};
  const app = { get: (path, ...handlers) => { routes[`GET ${path}`] = handlers; }, post: (path, ...handlers) => { routes[`POST ${path}`] = handlers; } };
  const audits = [];
  const { db, prisma } = fakeDatabase();
  registerPortfolioRoutes(app, {
    authMiddleware: "auth", requireAdmin: "admin", portfolioStore: createPortfolioStore({ prisma }),
    auditAdminChange: async (req, entry) => audits.push(entry), siteUrl: "https://site.example",
    fetchImpl: async () => jsonResponse(minimal()),
  });
  assert.deepEqual(routes["POST /api/portfolio/import"].slice(0, 2), ["auth", "admin"]);
  assert.deepEqual(routes["GET /api/portfolio"].slice(0, 2), ["auth", "admin"]);
  const call = async (key, body) => {
    const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(name, value) { this.headers[name] = value; return this; }, json(payload) { this.body = payload; return this; } };
    await routes[key].at(-1)({ body, user: { organizationId: 7, userId: 3 } }, res);
    return res;
  };
  const preview = await call("POST /api/portfolio/import", {});
  assert.equal(preview.body.applied, false);
  assert.equal(preview.body.action, "create");
  assert.equal(db.revisions.length, 0);

  assert.equal((await call("POST /api/portfolio/import", { apply: true })).body.applied, true);
  assert.equal((await call("POST /api/portfolio/import", { apply: true })).body.action, "unchanged");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "PORTFOLIO_CONTENT_IMPORTED");

  const draft = await call("GET /api/portfolio");
  assert.equal(draft.body.revision, 1);
  assert.equal(draft.headers["Cache-Control"], "private, no-store");
});
