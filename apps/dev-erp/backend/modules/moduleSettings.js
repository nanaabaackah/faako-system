/** Modules an organisation can turn off. Everything else is always on. */
export const SWITCHABLE_MODULES = {
  rent: { label: "Rent", description: "Tenants, leases and rent payments." },
};

const CACHE_MS = 15_000;

/**
 * Reads and changes which modules are off. Turning a module off never deletes
 * its records, and turning it on never grants anyone permission to use it.
 */
export const createModuleSettings = ({ prisma, now = () => Date.now() }) => {
  const cache = new Map();

  const getDisabledModules = async (organizationId) => {
    if (!Number.isInteger(organizationId)) return [];
    const cached = cache.get(organizationId);
    if (cached && now() - cached.at < CACHE_MS) return cached.keys;
    const rows = await prisma.moduleSetting.findMany({
      where: { organizationId, enabled: false },
      select: { moduleKey: true },
    });
    const keys = rows.map((row) => row.moduleKey).filter((key) => Object.hasOwn(SWITCHABLE_MODULES, key));
    cache.set(organizationId, { at: now(), keys });
    return keys;
  };

  return {
    getDisabledModules,
    isModuleEnabled: async (organizationId, key) => !(await getDisabledModules(organizationId)).includes(key),
    /** For background jobs that work across organisations. */
    organizationsWithout: async (key) =>
      (await prisma.moduleSetting.findMany({ where: { moduleKey: key, enabled: false }, select: { organizationId: true } }))
        .map((row) => row.organizationId),
    setModuleEnabled: async ({ organizationId, key, enabled, userId }) => {
      if (!Object.hasOwn(SWITCHABLE_MODULES, key)) return null;
      const setting = await prisma.moduleSetting.upsert({
        where: { organizationId_moduleKey: { organizationId, moduleKey: key } },
        update: { enabled, updatedById: userId ?? null },
        create: { organizationId, moduleKey: key, enabled, updatedById: userId ?? null },
      });
      cache.delete(organizationId);
      return setting;
    },
  };
};

export const registerModuleSettingRoutes = (app, { authMiddleware, requireAdmin, moduleSettings, auditAdminChange, getRentObligations }) => {
  const list = async (organizationId) => {
    const disabled = await moduleSettings.getDisabledModules(organizationId);
    return Object.entries(SWITCHABLE_MODULES).map(([key, module]) => ({ key, ...module, enabled: !disabled.includes(key) }));
  };

  app.get("/api/settings/modules", authMiddleware, requireAdmin, async (req, res) => {
    const modules = await list(req.user.organizationId);
    res.set("Cache-Control", "private, no-store");
    // The balances to export before Rent goes off. They keep changing with the date.
    res.json({ modules, rentObligations: await getRentObligations(req.user.organizationId) });
  });

  app.patch("/api/settings/modules/:key", authMiddleware, requireAdmin, async (req, res) => {
    const { key } = req.params;
    if (!Object.hasOwn(SWITCHABLE_MODULES, key)) return res.status(404).json({ error: "This module cannot be turned off." });
    if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "enabled must be true or false." });
    const { organizationId, userId } = req.user;
    const wasEnabled = await moduleSettings.isModuleEnabled(organizationId, key);
    await moduleSettings.setModuleEnabled({ organizationId, key, enabled: req.body.enabled, userId });
    if (wasEnabled !== req.body.enabled) {
      await auditAdminChange(req, {
        action: req.body.enabled ? "MODULE_ENABLED" : "MODULE_DISABLED",
        targetType: "module",
        targetId: key,
        severity: "warning",
        summary: `Turned ${SWITCHABLE_MODULES[key].label} ${req.body.enabled ? "on" : "off"}.`,
      });
    }
    return res.json({ modules: await list(organizationId) });
  });
};
