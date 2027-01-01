import express from "express";
import { RESUME_MAX_BYTES } from "./portfolioDocuments.js";
import { IMAGE_MAX_UPLOAD_BYTES } from "./portfolioImages.js";
import { PortfolioError, fetchSiteContent, resolvePortfolioSiteUrl } from "./portfolioStore.js";

const sendError = (res, error) => {
  if (!(error instanceof PortfolioError)) throw error;
  return res.status(error.status).json({
    error: error.message,
    ...(error.issues ? { issues: error.issues } : {}),
    ...(error.action ? { action: error.action } : {}),
    ...(error.revision !== undefined ? { revision: error.revision } : {}),
    ...(error.privacy ? { privacy: error.privacy } : {}),
    ...(error.code ? { code: error.code } : {}),
  });
};

export const registerPortfolioRoutes = (app, { authMiddleware, requireAdmin, portfolioStore, portfolioDocuments, portfolioImages, portfolioPublishing, auditAdminChange, siteUrl, fetchImpl, readSiteMedia }) => {
  // Publishing: status and history, publish the draft, and roll back to an earlier snapshot.
  app.get("/api/portfolio/publications", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await portfolioPublishing.list(req.user.organizationId));
  });

  app.get("/api/portfolio/privacy-check", authMiddleware, requireAdmin, async (req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      return res.json(await portfolioPublishing.privacyCheck(req.user.organizationId));
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.post("/api/portfolio/publish", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const result = await portfolioPublishing.publish(req.user, req.body?.target, Number(req.body?.baseRevision), req.body?.acknowledgePrivacy === true);
      await auditAdminChange(req, {
        action: "PORTFOLIO_PUBLISHED", targetType: "portfolio", targetId: String(req.user.organizationId),
        summary: `Published portfolio version ${result.revision} to the ${result.target === "LIVE" ? "live site" : "preview"}.`,
        // Where and what kind, never the matched text itself.
        metadata: { publicationId: result.id, target: result.target, revision: result.revision, hookStatus: result.hookStatus, privacyWarningsAcknowledged: result.privacyWarnings },
      });
      return res.status(result.hookStatus === "SENT" ? 200 : 502).json(result.hookStatus === "SENT" ? result : { ...result, error: `The snapshot is saved, but the build did not start: ${result.hookError} Try publishing again.` });
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.post("/api/portfolio/publications/:id/republish", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const publicationId = Number(req.params.id);
      if (!Number.isInteger(publicationId) || publicationId < 1) throw new PortfolioError(400, "Choose a publication.");
      const result = await portfolioPublishing.republish(req.user, publicationId);
      await auditAdminChange(req, {
        action: "PORTFOLIO_ROLLED_BACK", targetType: "portfolio", targetId: String(req.user.organizationId),
        summary: `Published publication ${publicationId} (version ${result.revision}) to the live site again.`,
        metadata: { publicationId: result.id, restoredFromId: publicationId, revision: result.revision, hookStatus: result.hookStatus },
      });
      return res.status(result.hookStatus === "SENT" ? 200 : 502).json(result.hookStatus === "SENT" ? result : { ...result, error: `The snapshot is saved, but the build did not start: ${result.hookError} Try again.` });
    } catch (error) {
      return sendError(res, error);
    }
  });

  // For the portfolio build only, behind PORTFOLIO_BUILD_TOKEN. Never cached.
  const bearer = (req) => String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  app.get("/api/public/portfolio/snapshot", async (req, res) => {
    try {
      const row = await portfolioPublishing.latestForBuild(req.query?.target, bearer(req));
      res.set("Cache-Control", "no-store");
      return res.json({ publicationId: row.id, revision: row.revision, checksum: row.checksum, content: row.content, resumePdf: Boolean(row.resumePdf), images: row.images ?? [] });
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.get("/api/public/portfolio/snapshot/resume.pdf", async (req, res) => {
    try {
      const row = await portfolioPublishing.latestForBuild(req.query?.target, bearer(req));
      if (!row.resumePdf) throw new PortfolioError(404, "That snapshot has no résumé PDF.");
      res.set({ "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.send(Buffer.from(row.resumePdf));
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.get("/api/public/portfolio/snapshot/image", async (req, res) => {
    try {
      const bytes = await portfolioPublishing.imageForBuild(req.query?.target, bearer(req), req.query?.path);
      res.set({ "Content-Type": "image/webp", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.send(bytes);
    } catch (error) {
      return sendError(res, error);
    }
  });

  // Uploaded images: the list, uploading, the file or its thumbnail, and deleting.
  const imageParam = (req) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new PortfolioError(400, "Choose an image.");
    return id;
  };

  app.get("/api/portfolio/images", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await portfolioImages.list(req.user.organizationId));
  });

  app.post("/api/portfolio/images", authMiddleware, requireAdmin,
    express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: IMAGE_MAX_UPLOAD_BYTES }),
    async (req, res) => {
      try {
        if (!req.is(["image/jpeg", "image/png", "image/webp"])) throw new PortfolioError(415, "Upload a JPEG, PNG or WebP image.");
        const { image, created } = await portfolioImages.save(req.user, req.body, req.get("x-file-name"));
        if (created) {
          await auditAdminChange(req, {
            action: "PORTFOLIO_IMAGE_UPLOADED", targetType: "portfolio", targetId: String(req.user.organizationId),
            summary: `Uploaded the portfolio image ${image.path}.`, metadata: { imageId: image.id, path: image.path, size: image.size, checksum: image.checksum },
          });
        }
        return res.status(created ? 201 : 200).json({ image, created });
      } catch (error) {
        return sendError(res, error);
      }
    },
    (error, req, res, next) => (error?.type === "entity.too.large" ? res.status(413).json({ error: "The image is larger than 15 MB." }) : next(error)));

  app.get("/api/portfolio/images/:id/file", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const bytes = await portfolioImages.read(req.user.organizationId, imageParam(req), req.query?.size === "thumbnail" ? "thumbnail" : "full");
      res.set({ "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
      return res.send(bytes);
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.delete("/api/portfolio/images/:id", authMiddleware, requireAdmin, async (req, res) => {
    try {
      const removed = await portfolioImages.remove(req.user.organizationId, imageParam(req));
      await auditAdminChange(req, {
        action: "PORTFOLIO_IMAGE_DELETED", targetType: "portfolio", targetId: String(req.user.organizationId),
        summary: `Deleted the portfolio image ${removed.path}.`, metadata: { imageId: removed.id, path: removed.path, checksum: removed.checksum },
      });
      return res.json({ deleted: true });
    } catch (error) {
      return sendError(res, error);
    }
  });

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
