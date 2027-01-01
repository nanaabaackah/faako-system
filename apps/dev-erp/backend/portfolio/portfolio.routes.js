import express from "express";
import { RESUME_MAX_BYTES } from "./portfolioDocuments.js";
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

export const registerPortfolioRoutes = (app, { authMiddleware, requireAdmin, portfolioStore, portfolioDocuments, auditAdminChange, siteUrl, fetchImpl, readSiteMedia }) => {
  // The résumé PDF: its details, the file itself, and replacing it.
  app.get("/api/portfolio/documents/resume", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await portfolioDocuments.getResume(req.user.organizationId));
  });

  app.get("/api/portfolio/documents/resume/file", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const { bytes, fileName } = await portfolioDocuments.readResumeFile(req.user.organizationId);
      res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      return res.send(bytes);
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.put("/api/portfolio/documents/resume", authMiddleware, requireAdmin,
    express.raw({ type: "application/pdf", limit: RESUME_MAX_BYTES }),
    async (req, res) => {
      try {
        if (!req.is("application/pdf")) throw new PortfolioError(415, "That file is not a PDF.");
        const saved = await portfolioDocuments.saveResume(req.user, req.body, req.get("x-file-name"));
        await auditAdminChange(req, {
          action: "PORTFOLIO_RESUME_UPLOADED", targetType: "portfolio", targetId: String(req.user.organizationId),
          summary: "Uploaded a new résumé PDF for the portfolio.", metadata: { size: saved.size, checksum: saved.checksum },
        });
        return res.json(await portfolioDocuments.getResume(req.user.organizationId));
      } catch (error) {
        return sendError(res, error);
      }
    },
    // Bodies over the limit are refused before they reach the handler.
    (error, req, res, next) => (error?.type === "entity.too.large" ? res.status(413).json({ error: "The PDF is larger than 5 MB." }) : next(error)));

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
