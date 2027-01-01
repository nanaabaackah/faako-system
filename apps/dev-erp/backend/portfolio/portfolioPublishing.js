import crypto from "node:crypto";
import { PortfolioError, checkPortfolioDraft, portfolioChecksum } from "./portfolioStore.js";
import { checkPortfolioPrivacy } from "./privacyCheck.js";
import { createPortfolioImages } from "./portfolioImages.js";

export const PUBLISH_TARGETS = Object.freeze({ live: "LIVE", preview: "PREVIEW" });
// Deploy hooks are Cloudflare Pages addresses; nothing else is ever called.
const DEPLOY_HOOK = /^https:\/\/api\.cloudflare\.com\/client\/v4\/pages\/webhooks\/deploy_hooks\/[A-Za-z0-9-]+$/;
const HOOK_TIMEOUT_MS = 15_000;

/** Publishing settings come only from the server's environment. */
export const resolvePublishingConfig = (env) => ({
  organizationSlug: String(env.PORTFOLIO_ORGANIZATION_SLUG || env.DEFAULT_ORG_SLUG || "bynana-portfolio").trim(),
  hooks: { LIVE: String(env.PORTFOLIO_DEPLOY_HOOK_LIVE || "").trim(), PREVIEW: String(env.PORTFOLIO_DEPLOY_HOOK_PREVIEW || "").trim() },
  buildToken: String(env.PORTFOLIO_BUILD_TOKEN || "").trim(),
  previewUrl: String(env.PORTFOLIO_PREVIEW_URL || "").trim(),
});

const sameSecret = (supplied, expected) => {
  const a = Buffer.from(String(supplied || ""));
  const b = Buffer.from(String(expected || ""));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};

const targetFrom = (value) => {
  const target = PUBLISH_TARGETS[String(value || "").toLowerCase()];
  if (!target) throw new PortfolioError(400, "Choose live or preview.");
  return target;
};

export const createPortfolioPublishing = ({ prisma, config, fetchImpl = fetch, portfolioImages = createPortfolioImages({ prisma }) }) => {
  const portfolioOrganizationId = async () => (await prisma.organization.findFirst({ where: { slug: config.organizationSlug }, select: { id: true } }))?.id ?? null;
  const requirePortfolioOrganization = async (organizationId) => {
    if ((await portfolioOrganizationId()) !== organizationId) throw new PortfolioError(403, "This organisation does not publish the portfolio site.");
  };
  const hookFor = (target) => {
    const url = config.hooks[target];
    if (!DEPLOY_HOOK.test(url)) throw new PortfolioError(503, `Publishing is not set up yet: the ${target === "LIVE" ? "live" : "preview"} deploy hook is missing.`);
    return url;
  };
  const triggerBuild = async (url) => {
    try {
      const response = await fetchImpl(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(HOOK_TIMEOUT_MS) });
      return response.ok ? { hookStatus: "SENT", hookError: null } : { hookStatus: "FAILED", hookError: `Cloudflare answered ${response.status}.` };
    } catch {
      return { hookStatus: "FAILED", hookError: "Cloudflare could not be reached." };
    }
  };
  // Saves an unchangeable snapshot, then asks Cloudflare to build it.
  const publishSnapshot = async ({ organizationId, userId, target, content, revision, resumePdf, resumePdfChecksum, images, restoredFromId = null }) => {
    const url = hookFor(target);
    const row = await prisma.portfolioPublication.create({ data: {
      organizationId, target, revision, content, checksum: portfolioChecksum(content), resumePdf, resumePdfChecksum, images,
      restoredFromId, publishedById: userId ?? null, hookStatus: "PENDING",
    } });
    const hook = await triggerBuild(url);
    await prisma.portfolioPublication.update({ where: { id: row.id }, data: hook });
    return { id: row.id, target, revision, ...hook };
  };

  // What is public already: the live snapshot, or before the first publish, the imported site.
  const privacyBaseline = async (organizationId) => {
    const live = await prisma.portfolioPublication.findFirst({ where: { organizationId, target: "LIVE" }, orderBy: { createdAt: "desc" }, select: { content: true } });
    if (live) return live.content;
    const imported = await prisma.portfolioRevision.findFirst({ where: { organizationId, source: "IMPORT" }, orderBy: { revision: "asc" }, select: { content: true } });
    return imported?.content ?? null;
  };
  const privacyFor = async (organizationId, content) => checkPortfolioPrivacy(content, await privacyBaseline(organizationId));

  const publishing = {
    /** Privacy findings in the current draft, for the publisher to review before publishing. */
    privacyCheck: async (organizationId) => {
      const draft = await prisma.portfolioContent.findUnique({ where: { organizationId }, select: { draft: true } });
      if (!draft) throw new PortfolioError(404, "Import the site content first.");
      return privacyFor(organizationId, draft.draft);
    },

    /** Publishing status and history, newest first, without the snapshots themselves. */
    list: async (organizationId) => {
      const isPortfolio = (await portfolioOrganizationId()) === organizationId;
      const rows = await prisma.portfolioPublication.findMany({
        where: { organizationId }, orderBy: { createdAt: "desc" }, take: 50,
        select: { id: true, target: true, revision: true, hookStatus: true, hookError: true, restoredFromId: true, publishedById: true, createdAt: true, resumePdfChecksum: true },
      });
      const ids = [...new Set(rows.map((row) => row.publishedById).filter(Boolean))];
      const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true, fullName: true } }) : [];
      const names = new Map(users.map((user) => [user.id, user.fullName]));
      return {
        publishing: {
          portfolioOrganization: isPortfolio,
          live: DEPLOY_HOOK.test(config.hooks.LIVE),
          preview: DEPLOY_HOOK.test(config.hooks.PREVIEW),
          previewUrl: config.previewUrl || null,
        },
        publications: rows.map(({ publishedById, resumePdfChecksum, ...row }) => ({ ...row, publishedBy: names.get(publishedById) ?? null, hasResumePdf: Boolean(resumePdfChecksum) })),
      };
    },

    /** Publishes the current draft, with the current résumé PDF, to the live site or the preview. */
    publish: async ({ organizationId, userId }, targetKey, baseRevision, acknowledgePrivacy = false) => {
      const target = targetFrom(targetKey);
      await requirePortfolioOrganization(organizationId);
      hookFor(target);
      const draft = await prisma.portfolioContent.findUnique({ where: { organizationId } });
      if (!draft) throw new PortfolioError(404, "Import the site content first.");
      if (draft.revision !== baseRevision) throw new PortfolioError(409, "The draft changed since this page loaded. Reload to publish the latest version.", { revision: draft.revision });
      const content = checkPortfolioDraft(draft.draft);
      const privacy = await privacyFor(organizationId, content);
      if (privacy.blocking.length) throw new PortfolioError(422, "The draft contains something that looks like a secret. Remove it before publishing.", { privacy, code: "PRIVACY_BLOCKED" });
      if (privacy.warnings.length && acknowledgePrivacy !== true) throw new PortfolioError(409, "Review the privacy warnings before publishing.", { privacy, code: "PRIVACY_REVIEW" });
      const images = await portfolioImages.forContent(organizationId, content);
      const resume = await prisma.portfolioDocument.findUnique({ where: { organizationId_kind: { organizationId, kind: "RESUME" } }, select: { bytes: true, checksum: true } });
      const result = await publishSnapshot({ organizationId, userId, target, content, revision: draft.revision, resumePdf: resume?.bytes ?? null, resumePdfChecksum: resume?.checksum ?? null, images });
      return { ...result, privacyWarnings: privacy.warnings.map(({ path, kind }) => ({ path, kind })) };
    },

    /** Rollback: publishes an earlier snapshot to the live site again, exactly as it was. */
    republish: async ({ organizationId, userId }, publicationId) => {
      await requirePortfolioOrganization(organizationId);
      const source = await prisma.portfolioPublication.findFirst({ where: { id: publicationId, organizationId } });
      if (!source) throw new PortfolioError(404, "That publication was not found.");
      return publishSnapshot({
        organizationId, userId, target: "LIVE", content: source.content, revision: source.revision,
        resumePdf: source.resumePdf, resumePdfChecksum: source.resumePdfChecksum, images: source.images ?? [], restoredFromId: source.id,
      });
    },

    /** For the portfolio build only: the latest snapshot for a target, behind the build secret. */
    latestForBuild: async (targetKey, token) => {
      if (!config.buildToken || !sameSecret(token, config.buildToken)) throw new PortfolioError(401, "Not authorised.");
      const target = targetFrom(targetKey);
      const organizationId = await portfolioOrganizationId();
      const row = organizationId === null ? null : await prisma.portfolioPublication.findFirst({ where: { organizationId, target }, orderBy: { createdAt: "desc" } });
      if (!row) throw new PortfolioError(404, `Nothing has been published for ${target.toLowerCase()} yet.`);
      return row;
    },

    /** For the portfolio build only: an uploaded image the latest snapshot for a target uses. */
    imageForBuild: async (targetKey, token, path) => {
      const row = await publishing.latestForBuild(targetKey, token);
      return portfolioImages.readForBuild(row.organizationId, row.images, String(path || ""));
    },
  };
  return publishing;
};
