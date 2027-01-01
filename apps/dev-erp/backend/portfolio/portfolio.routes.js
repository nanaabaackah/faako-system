import { PortfolioError, fetchSiteContent, resolvePortfolioSiteUrl } from "./portfolioStore.js";

const sendError = (res, error) => {
  if (!(error instanceof PortfolioError)) throw error;
  return res.status(error.status).json({
    error: error.message,
    ...(error.issues ? { issues: error.issues } : {}),
    ...(error.action ? { action: error.action } : {}),
    ...(error.revision !== undefined ? { revision: error.revision } : {}),
  });
};

export const registerPortfolioRoutes = (app, { authMiddleware, requireAdmin, portfolioStore, auditAdminChange, siteUrl, fetchImpl, readSiteMedia }) => {
  // The site's own images, for the image picker.
  app.get("/api/portfolio/media", authMiddleware, requireAdmin, async (req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      return res.json(await readSiteMedia());
    } catch (error) {
      return sendError(res, error);
    }
  });

  // The draft in the admin's own organisation.
  app.get("/api/portfolio", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await portfolioStore.get(req.user.organizationId));
  });

  // Saves the draft. Autosaves are recorded in the version history, not the audit log.
  app.put("/api/portfolio/draft", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const baseRevision = Number(req.body?.baseRevision);
      if (!Number.isInteger(baseRevision) || baseRevision < 1) return res.status(400).json({ error: "baseRevision must be the draft revision you started from." });
      return res.json(await portfolioStore.saveDraft(req.user, req.body?.content, baseRevision));
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.get("/api/portfolio/revisions", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json({ revisions: await portfolioStore.listRevisions(req.user.organizationId, req.query?.limit) });
  });

  const revisionParam = (req) => {
    const revision = Number(req.params.revision);
    if (!Number.isInteger(revision) || revision < 1) throw new PortfolioError(400, "Choose a saved version.");
    return revision;
  };

  app.get("/api/portfolio/revisions/:revision", authMiddleware, requireAdmin, async (req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      return res.json(await portfolioStore.getRevision(req.user.organizationId, revisionParam(req)));
    } catch (error) {
      return sendError(res, error);
    }
  });

  // Makes an earlier version the draft again, as a new version.
  app.post("/api/portfolio/revisions/:revision/restore", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const restored = await portfolioStore.getRevision(req.user.organizationId, revisionParam(req));
      const result = await portfolioStore.saveDraft(req.user, restored.content, Number(req.body?.baseRevision), "RESTORE");
      if (result.saved) {
        await auditAdminChange(req, {
          action: "PORTFOLIO_DRAFT_RESTORED", targetType: "portfolio", targetId: String(req.user.organizationId),
          summary: `Restored portfolio version ${restored.revision} as the draft.`,
          metadata: { restoredRevision: restored.revision, revision: result.revision, checksum: result.checksum },
        });
      }
      return res.json(result);
    } catch (error) {
      return sendError(res, error);
    }
  });

  // { apply: false } shows what an import would do; { apply: true } stores it.
  app.post("/api/portfolio/import", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const content = await fetchSiteContent({ siteUrl: resolvePortfolioSiteUrl(siteUrl), fetchImpl });
      const { organizationId, userId } = req.user;
      if (req.body?.apply !== true) return res.json({ applied: false, ...(await portfolioStore.planImport(organizationId, content)) });
      const result = await portfolioStore.applyImport({ organizationId, userId }, content);
      if (result.action === "create") {
        await auditAdminChange(req, {
          action: "PORTFOLIO_CONTENT_IMPORTED", targetType: "portfolio", targetId: String(organizationId),
          summary: "Imported the live portfolio content as the first draft.",
          metadata: { revision: result.revision, checksum: result.checksum, ...result.summary },
        });
      }
      return res.json({ applied: result.action === "create", ...result });
    } catch (error) {
      return sendError(res, error);
    }
  });
};
