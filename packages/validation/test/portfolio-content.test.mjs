import assert from "node:assert/strict";
import test from "node:test";
import { parsePortfolioContent, PORTFOLIO_CONTENT_VERSION, PORTFOLIO_STATIC_PAGES } from "../src/portfolio-content.js";

const seo = (path) => ({ title: "A page", description: "What the page covers.", path });
const minimal = () => ({
  version: PORTFOLIO_CONTENT_VERSION,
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

const messages = (content) => {
  const result = parsePortfolioContent(content);
  assert.equal(result.success, false, "expected the content to be refused");
  return result.issues.map((item) => `${item.path}: ${item.message}`).join("\n");
};

test("valid content passes and comes back unchanged", () => {
  const content = minimal();
  const result = parsePortfolioContent(content);
  assert.equal(result.success, true, JSON.stringify(result.issues));
  assert.deepEqual(result.data, content);
});

test("unknown fields and other versions are refused, so typos never publish silently", () => {
  const content = minimal();
  content.home.heroTitel = "Typo";
  assert.match(messages(content), /^home: /m);
  assert.match(messages({ ...minimal(), version: 2 }), /^version: /m);
});

test("links must be site paths, https or mailto, and site links must lead to a real page", () => {
  for (const href of ["javascript:alert(1)", "http://example.com", "//example.com", "mailto:nobody"]) {
    const content = minimal();
    content.contact.links[0].href = href;
    assert.match(messages(content), /^contact\.links\.0\.href: Use a site path/m, href);
  }
  const content = minimal();
  content.home.projects[0].href = "/projects/missing";
  assert.match(messages(content), /^home\.projects\.0\.href: \/projects\/missing is not a page on the site\./m);
  content.home.projects[0].href = "/projects/odoo";
  content.articles.cards[0].cta.href = "/blog/missing";
  assert.match(messages(content), /^articles\.cards\.0\.cta\.href: \/blog\/missing is not a page/m);
});

test("images come only from the site's own files", () => {
  for (const imagePath of ["https://cdn.example.com/a.png", "/assets/a.png", "/imgs/a.exe", "/imgs/a.png?x=1"]) {
    const content = minimal();
    content.home.portraitImage = imagePath;
    assert.match(messages(content), /^home\.portraitImage: Choose one of the site's own images/m, imagePath);
  }
});

test("icons must be ones the site can show", () => {
  const content = minimal();
  content.home.skills[0].icon = "SiCobol";
  assert.match(messages(content), /^home\.skills\.0\.icon: /m);
  const contactContent = minimal();
  contactContent.contact.links[0].icon = "SiReact";
  assert.match(messages(contactContent), /^contact\.links\.0\.icon: /m);
});

test("slugs are unique and match their page address", () => {
  const content = minimal();
  content.caseStudies.push(structuredClone(content.caseStudies[0]));
  assert.match(messages(content), /Two case studies use the slug "odoo"\./);
  const mismatch = minimal();
  mismatch.articlePages[0].seo.path = "/blog/other";
  assert.match(messages(mismatch), /^articlePages\.0\.seo\.path: Use \/blog\/odoo-notes\./m);
  const badSlug = minimal();
  badSlug.caseStudies[0].slug = "Odoo Notes";
  assert.match(messages(badSlug), /^caseStudies\.0\.slug: Use lowercase letters/m);
});

test("diagram lines must join real boxes, and About rows show either their own content or a list", () => {
  const content = minimal();
  content.caseStudies[0].diagrams[0].edges[0].to = "ghost";
  assert.match(messages(content), /^caseStudies\.0\.diagrams\.0\.edges\.0: This line connects a box the diagram does not have\./m);
  const row = minimal();
  row.about.rows[1].content = ["Inline copy"];
  assert.match(messages(row), /^about\.rows\.1: A row shows either its own content or a named list, not both\./m);
  const unknownList = minimal();
  unknownList.about.rows[1].contentList = "hobbies";
  assert.match(messages(unknownList), /^about\.rows\.1\.contentList: /m);
});

test("text has sensible limits, and only known static pages carry page SEO", () => {
  const content = minimal();
  content.pageSeo["/"].title = "x".repeat(71);
  assert.match(messages(content), /^pageSeo\.\/\.title: /m);
  const missingPage = minimal();
  delete missingPage.pageSeo["/contact"];
  assert.match(messages(missingPage), /^pageSeo\.\/contact: /m, "every static page needs SEO");
  const unknownPage = minimal();
  unknownPage.pageSeo["/secret"] = { title: "Secret", description: "Hidden." };
  assert.match(messages(unknownPage), /^pageSeo/m);
  const empty = minimal();
  empty.home.heroTitle = "";
  assert.match(messages(empty), /^home\.heroTitle: /m);
});

test("problems read as plain sentences the editor can show beside the field", () => {
  const issues = (content) => Object.fromEntries(parsePortfolioContent(content).issues.map((item) => [item.path, item.message]));
  const empty = minimal();
  empty.home.heroTitle = "";
  empty.home.stats[1].value = "";
  empty.contact.email = "not an email";
  empty.home.experienceStart.year = 1800;
  assert.deepEqual(issues(empty), {
    "home.heroTitle": "Fill this in.",
    "home.stats.1.value": "Fill this in.",
    "contact.email": "Enter an email address, such as hello@example.com.",
    "home.experienceStart.year": "Use a year from 1990 onwards.",
  });
  const long = minimal();
  long.home.heroTitle = "x".repeat(121);
  assert.equal(issues(long)["home.heroTitle"], "Keep this to 120 characters or fewer.");
  const both = minimal();
  both.home.stats[0] = { value: "5", dynamicValue: "experience", label: "Years" };
  assert.equal(issues(both)["home.stats.0"], "A figure is either fixed or calculated, not both.");
});
