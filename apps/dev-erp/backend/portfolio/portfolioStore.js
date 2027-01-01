import crypto from "node:crypto";
import { parsePortfolioContent } from "@faako/validation/portfolio-content";

const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
// Saves by the same person within this window update one history entry, so autosave
// keeps one version per editing session rather than one per keystroke pause.
export const PORTFOLIO_SESSION_WINDOW_MS = 10 * 60 * 1000;

export class PortfolioError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    Object.assign(this, details);
  }
}

// Same content, same checksum, whatever order its keys were written in.
const canonical = (value) => Array.isArray(value)
  ? `[${value.map(canonical).join(",")}]`
  : value && typeof value === "object"
    ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`
    : JSON.stringify(value);
export const portfolioChecksum = (content) => crypto.createHash("sha256").update(canonical(content)).digest("hex");

/** Counts shown before an import, so an admin can see what the content holds. */
export const summarizePortfolioContent = (content) => ({
  caseStudies: content.caseStudies.length,
  articles: content.articlePages.length,
  homeProjects: content.home.projects.length,
  experience: content.home.experience.length,
  services: content.home.services.length,
  pagesWithSeo: Object.keys(content.pageSeo).length,
});

/**
 * The site address comes only from server configuration, never from a request.
 * Production must use https; plain http is allowed only for a local site.
 */
export const resolvePortfolioSiteUrl = (value) => {
  const raw = String(value || "https://nanaabaackah.com").trim().replace(/\/+$/, "");
  let url;
  try { url = new URL(raw); } catch { throw new PortfolioError(500, "PORTFOLIO_SITE_URL is not a valid address."); }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new PortfolioError(500, "PORTFOLIO_SITE_URL must use https.");
  }
  return url.origin;
};

/** Reads the site's published content document and checks it against the shared format. */
export const fetchSiteContent = async ({ siteUrl, fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS }) => {
  const address = `${siteUrl}/portfolio-content.json`;
  let response;
  try {
    response = await fetchImpl(address, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new PortfolioError(502, "The portfolio site could not be reached. Try again shortly.");
  }
  if (!response.ok) throw new PortfolioError(502, `The portfolio site answered ${response.status} for its content document.`);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_DOCUMENT_BYTES) throw new PortfolioError(502, "The site's content document is larger than expected.");
  const body = await response.text();
  if (Buffer.byteLength(body) > MAX_DOCUMENT_BYTES) throw new PortfolioError(502, "The site's content document is larger than expected.");
  let document;
  try { document = JSON.parse(body); } catch { throw new PortfolioError(502, "The site's content document is not valid JSON."); }
  const result = parsePortfolioContent(document);
  if (!result.success) throw new PortfolioError(422, "The site's content does not pass the portfolio format.", { issues: result.issues });
  return result.data;
};

/** Checks content an admin saves. Returns the content, or a 422 with each problem and where it is. */
export const checkPortfolioDraft = (value) => {
  const result = parsePortfolioContent(value);
  if (!result.success) throw new PortfolioError(422, "The draft has problems to fix before it can be saved.", { issues: result.issues });
  return result.data;
};

const MEDIA_CACHE_MS = 5 * 60 * 1000;
const SITE_IMAGE = /^\/imgs\/[^?#]+\.(?:png|jpe?g|webp|gif|svg|avif)$/i;

/**
 * Reads the site's image list for the picker. It changes only when the site is rebuilt,
 * so one copy is kept for five minutes.
 */
export const createSiteMediaReader = ({ siteUrl, fetchImpl = fetch, now = () => Date.now() }) => {
  let cached = null;
  return async () => {
    if (cached && now() - cached.at < MEDIA_CACHE_MS) return cached.value;
    const origin = resolvePortfolioSiteUrl(siteUrl);
    let response;
    try {
      response = await fetchImpl(`${origin}/portfolio-media.json`, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch {
      throw new PortfolioError(502, "The portfolio site could not be reached. Try again shortly.");
    }
    if (!response.ok) throw new PortfolioError(502, `The portfolio site answered ${response.status} for its image list.`);
    const body = await response.text();
    if (Buffer.byteLength(body) > MAX_DOCUMENT_BYTES) throw new PortfolioError(502, "The site's image list is larger than expected.");
    let media;
    try { media = JSON.parse(body); } catch { throw new PortfolioError(502, "The site's image list is not valid JSON."); }
    if (media?.version !== 1 || !Array.isArray(media.images) || !media.images.every((image) => typeof image === "string" && SITE_IMAGE.test(image))) {
      throw new PortfolioError(502, "The site's image list is not in the expected format.");
    }
    cached = { at: now(), value: { siteUrl: origin, images: [...new Set(media.images)].sort() } };
    return cached.value;
  };
};

export const createPortfolioStore = ({ prisma, now = () => new Date() }) => {
  const current = (organizationId, tx = prisma) => tx.portfolioContent.findUnique({ where: { organizationId } });

  // What an import would do. It never overwrites a draft that differs from the site.
  const decide = (existing, checksum) => {
    if (!existing) return "create";
    return existing.checksum === checksum ? "unchanged" : "conflict";
  };

  return {
    get: async (organizationId) => {
      const row = await current(organizationId);
      if (!row) return { content: null, revision: 0 };
      return { content: row.draft, revision: row.revision, checksum: row.checksum, updatedAt: row.updatedAt, summary: summarizePortfolioContent(row.draft) };
    },

    planImport: async (organizationId, content) => {
      const checksum = portfolioChecksum(content);
      const existing = await current(organizationId);
      return { action: decide(existing, checksum), checksum, revision: existing?.revision ?? 0, summary: summarizePortfolioContent(content) };
    },

    /**
     * Saves a new draft. The caller sends the revision it started from; a save from an
     * older tab is refused instead of overwriting newer work. Unchanged content saves nothing.
     */
    saveDraft: async ({ organizationId, userId }, value, baseRevision, source = "EDIT") => {
      const content = checkPortfolioDraft(value);
      const checksum = portfolioChecksum(content);
      return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
        const existing = await current(organizationId, tx);
        if (!existing) throw new PortfolioError(404, "Import the site content first.");
        if (existing.revision !== baseRevision) {
          throw new PortfolioError(409, "The draft was saved from somewhere else. Reload to see the latest version.", { revision: existing.revision });
        }
        if (existing.checksum === checksum) return { saved: false, revision: existing.revision, checksum };
        const revision = existing.revision + 1;
        await tx.portfolioContent.update({ where: { organizationId }, data: { draft: content, revision, checksum, updatedById: userId ?? null } });
        const latest = await tx.portfolioRevision.findFirst({ where: { organizationId }, orderBy: { revision: "desc" } });
        const sameSession = source === "EDIT" && latest?.source === "EDIT" && latest.createdById === (userId ?? null)
          && now().getTime() - new Date(latest.updatedAt ?? latest.createdAt).getTime() < PORTFOLIO_SESSION_WINDOW_MS;
        if (sameSession) {
          await tx.portfolioRevision.update({ where: { id: latest.id }, data: { revision, content, checksum } });
        } else {
          await tx.portfolioRevision.create({ data: { organizationId, revision, content, checksum, source, createdById: userId ?? null } });
        }
        return { saved: true, revision, checksum };
      });
    },

    /** Saved versions, newest first, without their content. */
    listRevisions: async (organizationId, limit = 50) => {
      const rows = await prisma.portfolioRevision.findMany({
        where: { organizationId }, orderBy: { revision: "desc" }, take: Math.min(Math.max(Number(limit) || 50, 1), 200),
        select: { revision: true, source: true, checksum: true, createdById: true, createdAt: true, updatedAt: true },
      });
      const ids = [...new Set(rows.map((row) => row.createdById).filter(Boolean))];
      const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true, fullName: true } }) : [];
      const names = new Map(users.map((user) => [user.id, user.fullName]));
      return rows.map(({ createdById, ...row }) => ({ ...row, savedBy: names.get(createdById) ?? null }));
    },

    getRevision: async (organizationId, revision) => {
      const row = await prisma.portfolioRevision.findUnique({ where: { organizationId_revision: { organizationId, revision } } });
      if (!row) throw new PortfolioError(404, "That version was not found.");
      return { revision: row.revision, source: row.source, content: row.content, savedAt: row.updatedAt ?? row.createdAt };
    },

    /** Stores the site content as revision 1. Running it again changes nothing. */
    applyImport: async ({ organizationId, userId }, content) => {
      const checksum = portfolioChecksum(content);
      return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
        const existing = await current(organizationId, tx);
        const action = decide(existing, checksum);
        if (action === "conflict") {
          throw new PortfolioError(409, "The draft has changes that differ from the site, so the import was not applied.", { action });
        }
        if (action === "unchanged") return { action, checksum, revision: existing.revision, summary: summarizePortfolioContent(content) };
        await tx.portfolioRevision.create({ data: { organizationId, revision: 1, content, checksum, source: "IMPORT", createdById: userId ?? null } });
        await tx.portfolioContent.create({ data: { organizationId, draft: content, revision: 1, checksum, updatedById: userId ?? null } });
        return { action, checksum, revision: 1, summary: summarizePortfolioContent(content) };
      });
    },
  };
};
