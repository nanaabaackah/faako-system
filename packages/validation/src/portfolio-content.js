import { z } from "zod";

// The byNana portfolio's editable content, as one plain-data document. The site builds
// from it, and Dev ERP stores, edits and publishes it. Raise the version for any change
// an older site build could not read.
export const PORTFOLIO_CONTENT_VERSION = 1;

// Icon keys the site maps to icon components. Adding a key here needs the icon added to
// the page that shows it.
export const PORTFOLIO_HOME_ICON_KEYS = Object.freeze([
  "FaCss3Alt", "HiOutlineCircleStack", "HiOutlineCubeTransparent", "HiOutlineMap", "HiOutlineSwatch",
  "SiExpress", "SiFigma", "SiHtml5", "SiJavascript", "SiNodedotjs", "SiOdoo", "SiOpenai",
  "SiPostgresql", "SiPrisma", "SiPython", "SiReact", "SiTailwindcss", "SiVuedotjs",
]);
export const PORTFOLIO_CONTACT_ICON_KEYS = Object.freeze(["BsLinkedin", "CalendarTick", "DocumentDownload", "SiGithub", "SiGmail"]);
export const PORTFOLIO_STATIC_PAGES = Object.freeze(["/", "/about", "/resume", "/projects", "/blog", "/contact", "/privacy", "/404"]);
export const PORTFOLIO_ABOUT_LISTS = Object.freeze(["blogPosts", "certificates", "education", "projects", "services", "skills", "stackColumns"]);

// Plain messages: the editor shows them beside the field.
const text = (max = 2000) => z.string({ error: "Fill this in." }).min(1, "Fill this in.").max(max, `Keep this to ${max} characters or fewer.`);
const texts = (max) => z.array(text(max));
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");
const link = z.string().max(500).refine(
  (value) => /^\/(?!\/)\S*/.test(value) || /^https:\/\/[^\s/]+/.test(value) || /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  "Use a site path such as /projects/odoo, an https:// address or a mailto: address.",
);
// Images come only from the site's own files (owner decision, 31 Dec 2026).
const image = z.string().max(300).regex(/^\/imgs\/[^?#]+\.(?:png|jpe?g|webp|gif|svg|avif)$/i, "Choose one of the site's own images under /imgs/.");
const seoEntry = z.strictObject({ title: text(70), description: text(200), path: link });
const labelValue = z.strictObject({ label: text(120), value: text(300) });
const valueLabel = z.strictObject({ value: text(60), label: text(160) });
const homeIcon = z.enum(PORTFOLIO_HOME_ICON_KEYS);

const projectCard = z.strictObject({
  title: text(160), summary: text(600), stack: text(200), category: text(80), href: link, image, cta: text(60),
});

const home = z.strictObject({
  heroTitle: text(120),
  heroSubtitle: text(160),
  blurbTitle: text(400),
  blurbBody: text(600),
  portraitImage: image,
  experienceStart: z.strictObject({
    year: z.int({ error: "Use a year such as 2022." }).min(1990, "Use a year from 1990 onwards.").max(2100, "Use a year before 2100."),
    monthIndex: z.int().min(0).max(11),
  }),
  statsHeadline: text(300),
  statsIntro: text(600),
  // A figure is fixed (value) or worked out by the site (dynamicValue), never both.
  stats: z.array(z.strictObject({
    value: text(40).optional(),
    dynamicValue: z.enum(["experience", "organizations"]).optional(),
    label: text(120),
  }).refine((stat) => (stat.value === undefined) !== (stat.dynamicValue === undefined), "A figure is either fixed or calculated, not both.")),
  services: z.array(z.strictObject({ number: text(8), title: text(120), description: text(600), icon: homeIcon })),
  experience: z.array(z.strictObject({ company: text(120), role: text(120), summary: text(600), date: text(60) })),
  skills: z.array(z.strictObject({ label: text(60), icon: homeIcon })),
  projects: z.array(projectCard),
});

const aboutRow = z.strictObject({
  label: text(60),
  content: z.union([text(1000), texts(400)]).optional(),
  contentList: z.enum(PORTFOLIO_ABOUT_LISTS).optional(),
  contentType: z.enum(["list", "links", "projectLinks"]).optional(),
  sideTitle: text(60).optional(),
  sideType: z.enum(["list", "stack"]).optional(),
  sideList: z.enum(PORTFOLIO_ABOUT_LISTS).optional(),
}).refine((row) => (row.content === undefined) !== (row.contentList === undefined), "A row shows either its own content or a named list, not both.");

const about = z.strictObject({
  services: texts(200),
  stackColumns: z.array(texts(60)),
  blogPosts: texts(200),
  projects: z.array(z.strictObject({ label: text(300), href: link })),
  skills: texts(300),
  certificates: texts(200),
  education: texts(200),
  clarity: z.strictObject({ leftLines: texts(60), rightTop: text(60), rightBottom: text(60), centerLine: texts(200) }),
  rows: z.array(aboutRow),
});

const resume = z.strictObject({
  stats: z.array(valueLabel),
  experience: z.array(z.strictObject({ role: text(160), company: text(160), meta: text(160), highlights: texts(600) })),
  projectHighlights: z.array(z.strictObject({
    name: text(160), summary: text(600), stack: text(200), href: link, image, external: z.boolean().optional(),
  })),
  skillGroups: z.array(z.strictObject({ title: text(120), items: texts(200) })),
  certifications: texts(200),
  meta: z.array(labelValue),
});

const projectsPage = z.strictObject({
  projects: z.array(z.strictObject({
    title: text(160), summary: text(600), impact: text(300), stack: text(200), track: text(80),
    badge: text(60), href: link, image, cta: text(60),
  })),
});

const contact = z.strictObject({
  email: z.email("Enter an email address, such as hello@example.com.").max(254),
  links: z.array(z.strictObject({
    href: link, label: text(60), icon: z.enum(PORTFOLIO_CONTACT_ICON_KEYS), iconVariant: z.enum(["Bold", "Linear", "Outline"]).optional(),
  })),
  focusAreas: texts(80),
});

const caseSection = z.strictObject({
  id: slug,
  title: text(160),
  image,
  summary: text(1200).optional(),
  list: texts(800).optional(),
  cards: z.array(z.strictObject({ title: text(160), detail: text(1200) })).optional(),
  compare: z.strictObject({ beforeLabel: text(80), before: texts(400), afterLabel: text(80), after: texts(400) }).optional(),
});

const diagram = z.strictObject({
  id: slug,
  type: z.enum(["architecture", "class"]),
  title: text(160),
  caption: text(600),
  ariaLabel: text(300),
  nodes: z.array(z.strictObject({
    id: z.string().regex(/^[A-Za-z0-9_-]+$/), label: text(120), detail: text(300).optional(),
    x: z.number().optional(), y: z.number().optional(), tone: z.enum(["accent", "base", "light"]),
    attributes: texts(120).optional(),
  })),
  edges: z.array(z.strictObject({
    from: z.string(), to: z.string(), label: text(80), labelT: z.number().optional(), labelOffset: z.number().optional(),
  })),
});

const caseStudy = z.strictObject({
  slug,
  seo: seoEntry,
  eyebrow: text(60),
  title: text(160),
  summary: text(600),
  heroImage: image,
  supportingImages: z.array(image),
  discoveryImage: image,
  pills: texts(80),
  heroFacts: z.array(labelValue),
  atAGlance: z.array(labelValue),
  stats: z.array(valueLabel),
  challenges: texts(800),
  storefrontShowcase: z.strictObject({ label: text(120), headline: text(400), paragraphs: texts(1200), image }),
  sections: z.array(caseSection),
  actions: z.array(z.strictObject({ label: text(80), href: link, external: z.boolean().optional() })),
  diagrams: z.array(diagram).optional(),
});

const articles = z.strictObject({
  featured: z.strictObject({ title: text(200), summary: text(800), date: text(40), readTime: text(40), tags: texts(40), highlights: texts(400) }),
  cards: z.array(z.strictObject({
    title: text(200), date: text(40), readTime: text(40), image, summary: text(800), takeaways: texts(400), tags: texts(40),
    cta: z.strictObject({ label: text(60), href: link }),
  })),
  quickNotes: texts(400),
  readingList: z.array(z.strictObject({ title: text(200), source: text(120), href: link })),
});

const articlePage = z.strictObject({
  slug,
  seo: seoEntry,
  eyebrow: text(60),
  title: text(200),
  summary: text(800),
  tags: texts(40),
  quickFacts: z.array(labelValue),
  sections: z.array(z.strictObject({
    id: slug,
    title: text(160),
    list: texts(800).optional(),
    cards: z.array(z.strictObject({ title: text(160), detail: text(1200), tag: text(40).optional() })).optional(),
    gallery: z.array(z.strictObject({ src: image, alt: text(300) })).optional(),
  })),
});

const pageSeo = z.strictObject({
  title: text(70), description: text(200), schemaType: z.enum(["ProfilePage"]).optional(), noIndex: z.boolean().optional(),
});

const duplicates = (values) => values.filter((value, index) => values.indexOf(value) !== index);

export const portfolioContentSchema = z.strictObject({
  version: z.literal(PORTFOLIO_CONTENT_VERSION),
  home,
  about,
  resume,
  projectsPage,
  contact,
  caseStudies: z.array(caseStudy).min(1),
  articles,
  articlePages: z.array(articlePage),
  pageSeo: z.record(z.enum(PORTFOLIO_STATIC_PAGES), pageSeo),
}).superRefine((content, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: "custom", path, message });
  const caseSlugs = content.caseStudies.map((study) => study.slug);
  const articleSlugs = content.articlePages.map((page) => page.slug);
  for (const slugValue of new Set(duplicates(caseSlugs))) issue(["caseStudies"], `Two case studies use the slug "${slugValue}".`);
  for (const slugValue of new Set(duplicates(articleSlugs))) issue(["articlePages"], `Two articles use the slug "${slugValue}".`);

  content.caseStudies.forEach((study, index) => {
    if (study.seo.path !== `/projects/${study.slug}`) issue(["caseStudies", index, "seo", "path"], `Use /projects/${study.slug}.`);
    for (const id of new Set(duplicates(study.sections.map((section) => section.id)))) issue(["caseStudies", index, "sections"], `Two sections use the id "${id}".`);
    (study.diagrams || []).forEach((item, diagramIndex) => {
      const nodeIds = new Set(item.nodes.map((node) => node.id));
      item.edges.forEach((edge, edgeIndex) => {
        if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
          issue(["caseStudies", index, "diagrams", diagramIndex, "edges", edgeIndex], "This line connects a box the diagram does not have.");
        }
      });
    });
  });
  content.articlePages.forEach((page, index) => {
    if (page.seo.path !== `/blog/${page.slug}`) issue(["articlePages", index, "seo", "path"], `Use /blog/${page.slug}.`);
  });

  // Links inside the site must lead to a page it builds.
  const cases = new Set(caseSlugs);
  const articleSet = new Set(articleSlugs);
  const checkLinks = (value, path) => {
    if (Array.isArray(value)) value.forEach((item, index) => checkLinks(item, [...path, index]));
    else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key === "href" && typeof item === "string" && item.startsWith("/")) {
          const [, section, target] = item.match(/^\/(projects|blog)\/([^/?#]+)/) || [];
          const missing = section === "projects" ? !cases.has(target) : section === "blog" ? !articleSet.has(target) : false;
          if (missing) issue([...path, key], `${item} is not a page on the site.`);
        } else checkLinks(item, [...path, key]);
      }
    }
  };
  checkLinks(content, []);
});

/** Checks portfolio content. Returns the content, or readable issues with where each one is. */
export const parsePortfolioContent = (value) => {
  const result = portfolioContentSchema.safeParse(value);
  if (result.success) return { success: true, data: result.data };
  return {
    success: false,
    issues: result.error.issues.map((item) => ({ path: item.path.join("."), message: item.message })),
  };
};
