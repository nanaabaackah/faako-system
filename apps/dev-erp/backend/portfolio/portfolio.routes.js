import { PortfolioError, fetchSiteContent, resolvePortfolioSiteUrl } from "./portfolioStore.js";

const sendError = (res, error) => {
  if (!(error instanceof PortfolioError)) throw error;
  return res.status(error.status).json({ error: error.message, ...(error.issues ? { issues: error.issues } : {}), ...(error.action ? { action: error.action } : {}) });
};

export const registerPortfolioRoutes = (app, { authMiddleware, requireAdmin, portfolioStore, auditAdminChange, siteUrl, fetchImpl }) => {
  // The draft in the admin's own organisation.
  app.get("/api/portfolio", authMiddleware, requireAdmin, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await portfolioStore.get(req.user.organizationId));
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
