import { resolveMountedRequestPath } from "./auth.middleware.js";
import { hasModuleAccess } from "@faako/security";

const normalizeModuleName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

const normalizeRoleName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

const toMatcher = (matcher) => {
  if (matcher instanceof RegExp) return matcher;
  if (typeof matcher === "function") return matcher;
  return new RegExp(String(matcher || "$.^"));
};

const routeMatches = (matcher, requestPath, req) => {
  if (typeof matcher === "function") {
    return Boolean(matcher(requestPath, req));
  }
  matcher.lastIndex = 0;
  return matcher.test(requestPath);
};

export const normalizeCapabilityModules = (modules) => {
  const source = Array.isArray(modules) ? modules : [modules];
  return Array.from(new Set(source.map(normalizeModuleName).filter(Boolean)));
};

export const createCapabilityAccessMiddleware =
  ({
    resolveAuthenticatedPayload,
    extractAllowedModules,
    routeCapabilities = [],
    publicPathMatchers = [],
    unrestrictedRoleNames = ["Admin"],
    getDisabledModules = async () => [],
    errorMessage = "You do not have access to this module.",
  }) =>
  async (req, res, next) => {
    try {
      const requestPath = resolveMountedRequestPath(req);
      const publicMatchers = publicPathMatchers.map(toMatcher);
      if (publicMatchers.some((matcher) => routeMatches(matcher, requestPath, req))) {
        return next();
      }

      const capability = routeCapabilities.find((entry) => {
        const matcher = toMatcher(entry.matcher ?? entry.pattern);
        return routeMatches(matcher, requestPath, req);
      });
      if (!capability) {
        return next();
      }

      const payload = req.user || (await resolveAuthenticatedPayload(req));
      if (!payload) {
        return next();
      }

      const acceptedModules = normalizeCapabilityModules(
        capability.modules ?? capability.module ?? capability.moduleKey
      );
      // A module that is turned off is closed to everyone, Admins included.
      const disabled = new Set(await getDisabledModules(payload.organizationId));
      const openModules = acceptedModules.filter((module) => !disabled.has(module));
      if (acceptedModules.length && !openModules.length) {
        return res.status(403).json({ error: "This module is turned off.", code: "MODULE_DISABLED" });
      }

      const roleName = normalizeRoleName(payload.roleName ?? payload.role?.name);
      const unrestrictedRoles = new Set(unrestrictedRoleNames.map(normalizeRoleName));
      if (roleName && unrestrictedRoles.has(roleName)) {
        return next();
      }

      const modules = normalizeCapabilityModules(
        typeof extractAllowedModules === "function"
          ? extractAllowedModules({ modules: payload.modules ?? payload.allowedModules ?? [] })
          : payload.modules ?? payload.allowedModules ?? []
      );

      if (
        openModules.some((module) =>
          hasModuleAccess(modules, module)
        )
      ) {
        return next();
      }

      return res.status(403).json({
        error: capability.errorMessage || errorMessage,
        requiredModules: acceptedModules,
      });
    } catch (error) {
      return next(error);
    }
  };
