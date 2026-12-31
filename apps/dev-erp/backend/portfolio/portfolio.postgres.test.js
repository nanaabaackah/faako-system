import assert from "node:assert/strict";
import test from "node:test";
import prismaPkg from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PORTFOLIO_STATIC_PAGES } from "@faako/validation/portfolio-content";
import { createPortfolioStore } from "./portfolioStore.js";

const databaseUrl = process.env.DEV_ERP_TEST_DATABASE_URL || "";
if (databaseUrl) {
  const { hostname, pathname } = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname) || !/(?:^|[_-])(test|tmp|disposable)(?:$|[_-])/i.test(pathname.slice(1))) {
    throw new Error("DEV_ERP_TEST_DATABASE_URL must identify a disposable loopback test database.");
  }
}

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

  await t.test("each organisation has its own draft", async () => {
    assert.equal((await store.get(beta.id)).content, null);
    assert.equal((await store.applyImport({ organizationId: beta.id, userId: null }, minimal())).action, "create");
    await assert.rejects(prisma.portfolioRevision.create({ data: { organizationId: beta.id, revision: 1, content: {}, checksum: "x", source: "IMPORT" } }), /Unique constraint/i);
  });
});
