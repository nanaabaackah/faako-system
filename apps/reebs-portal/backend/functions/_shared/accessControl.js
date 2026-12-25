/* eslint-disable no-undef */
import { isCrossSiteBrowserRequest, isTrustedBrowserMutation, json } from "./http.js";
import { hasPermissionIdentifier } from "@faako/security";
import {
  applyRequestOrganizationContext,
  resolveAuthorizedOrganizationId,
} from "./organization.js";
import { isSuperuser } from "./superuser.js";
import {
  getBearerUserTokenFromEvent,
  getCookieUserTokenFromEvent,
  requireUser,
} from "./userAuth.js";

// The sign-in address given to the first account at first-run setup. Since RB-28
// (25 Dec 2026) it grants nothing by itself: the Superuser role does (superuser.js).
export const SYSTEM_ADMIN_EMAIL = String(
  process.env.SYSTEM_ADMIN_EMAIL || "system_admin@reebs.com"
)
  .trim()
  .toLowerCase();

const LEGACY_ROLE_ALIASES = {
  // A Superuser is an Owner for every role-name check (RB-28).
  superuser: "owner",
  viewer: "staff",
  custodian: "staff",
  sales: "staff",
};

const ROLE_PERMISSIONS = {
  owner: ["*"],
  admin: ["*"],
  manager: [
    "inventory:read",
    "inventory:write",
    "inventory:adjust",
    "inventory:approve",
    "inventory:cost_view",
    "orders:read",
    "orders:write",
    "payments:read",
    "payments:record_manual",
    "payments:verify",
    "payments:reconcile",
    "payments:provider_details_view",
    "bookings:read",
    "bookings:write",
    "bookings:price_override",
    "bookings:discount",
    "customers:read",
    "customers:write",
    "deliveries:read",
    "deliveries:write",
    "maintenance:read",
    "maintenance:write",
    "financials:read",
    "documents:read",
    "documents:write",
    "invoices:read",
    "invoices:write",
    "invoices:issue",
    "invoices:send",
    "invoices:void",
    "invoices:export",
    "marketing:read",
    "marketing:write",
    "expenses:read",
    "expenses:write",
    "commercial-config:view",
    "timesheets:manage",
    "vendors:read",
    "vendors:write",
    "users:read",
    "website-content:write",
    "water:read",
  ],
  // Owner decision #2 (R6, 25 Dec 2026): Warehouse records stock adjustments (receive,
  // count, damage) through the audited ledger, and nothing else on Stock: no product,
  // price, variant or website edits, no archive and no cost prices.
  warehouse: [
    "inventory:read",
    "inventory:adjust",
    "maintenance:read",
    "maintenance:write",
  ],
  staff: [
    "inventory:read",
    "orders:read",
    "orders:write",
    "payments:read",
    "payments:record_manual",
    "bookings:read",
    "bookings:write",
    "customers:read",
    "customers:write",
  ],
  driver: [
    "orders:read",
    "bookings:read",
    "customers:read",
    "deliveries:read",
    "deliveries:write",
  ],
  water: ["water:read", "water:write", "water-pricing:view"],
};

export const normalizeRole = (role) => {
  const normalized = String(role || "").trim().toLowerCase();
  return LEGACY_ROLE_ALIASES[normalized] || normalized;
};

export const isSystemAdminUser = (user) => isSuperuser(user);

export const hasAnyRole = (user, roles = []) => {
  if (!Array.isArray(roles) || roles.length === 0) return true;
  const role = normalizeRole(user?.role);
  return roles.some((allowedRole) => role === normalizeRole(allowedRole));
};

// Owner decision (RB-07, 24 Dec 2026): access comes from roles, plus one
// per-user switch. Only the permissions listed here can be granted to a single
// user, by storing true under that key in "user".permissions. Every other key
// stored there is ignored, as it always was.
export const USER_GRANTABLE_PERMISSIONS = Object.freeze(["inventory:cost_view"]);

const readUserPermissions = (user) => {
  const value = user?.permissions;
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};

export const hasUserGrant = (user, permission) =>
  USER_GRANTABLE_PERMISSIONS.includes(permission) && readUserPermissions(user)[permission] === true;

export const hasPermission = (user, permission) => {
  if (!permission) return true;
  if (isSystemAdminUser(user)) return true;

  const role = normalizeRole(user?.role);
  const permissions = ROLE_PERMISSIONS[role] || [];
  return hasPermissionIdentifier(permissions, permission) || hasUserGrant(user, permission);
};

// Cost prices and historical sales value (RB-08). Retail stock value is price
// times stock, not cost, and stays visible.
export const INVENTORY_COST_FIELDS = Object.freeze([
  "purchasePriceGbp",
  "purchasePriceGhs",
  "purchasePriceCad",
  "saleValue",
]);

export const canViewCostPrices = (user) => hasPermission(user, "inventory:cost_view");

export const redactCostFields = (item, allowed) => {
  if (allowed || !item || typeof item !== "object") return item;
  const next = { ...item };
  for (const field of INVENTORY_COST_FIELDS) delete next[field];
  return next;
};

export const respond = (event, statusCode, payload = {}, options = {}) =>
  json(event, statusCode, payload, options);

export const isProductionRuntime = (env = process.env) => {
  const runtime = String(env?.APP_ENV || env?.NODE_ENV || "")
    .trim()
    .toLowerCase();
  return runtime === "production";
};

export const isDeployedRuntime = (env = process.env) => {
  const runtime = String(env?.APP_ENV || "")
    .trim()
    .toLowerCase();
  return runtime === "staging" || isProductionRuntime(env);
};

export const assertSeedActionsAllowed = (env = process.env) => {
  if (isDeployedRuntime(env)) {
    const error = new Error("Seed actions are disabled in deployed environments.");
    error.statusCode = 403;
    throw error;
  }

  if (String(env?.SEED_ENABLED || "").trim().toLowerCase() !== "true") {
    const error = new Error(
      "Seed actions are disabled. Set SEED_ENABLED=true to enable."
    );
    error.statusCode = 403;
    throw error;
  }
};

const buildForbiddenResponse = (event, methods, message) =>
  respond(event, 403, { error: message }, { methods });

const requireScopedUser = async (
  client,
  event,
  {
    methods = "GET,POST,OPTIONS",
    roles = [],
    permission = "",
    roleError = "Insufficient privileges.",
    permissionError = "Insufficient privileges.",
    body = null,
    allowCrossOrgForRoles = [],
  } = {}
) => {
  if (isCrossSiteBrowserRequest(event)) {
    return {
      errorResponse: buildForbiddenResponse(
        event,
        methods,
        "Cross-site requests are not allowed."
      ),
    };
  }

  const hasCookieCredential = Boolean(getCookieUserTokenFromEvent(event));
  const usesBearerCredential = !hasCookieCredential && Boolean(getBearerUserTokenFromEvent(event));
  if (!usesBearerCredential && !isTrustedBrowserMutation(event)) {
    return {
      errorResponse: buildForbiddenResponse(
        event,
        methods,
        "Request origin could not be verified."
      ),
    };
  }

  const authUser = await requireUser(client, event);
  if (!authUser) {
    return {
      errorResponse: respond(event, 401, { error: "Unauthorized" }, { methods }),
    };
  }

  if (!hasAnyRole(authUser, roles)) {
    return {
      errorResponse: buildForbiddenResponse(event, methods, roleError),
    };
  }

  if (!hasPermission(authUser, permission)) {
    return {
      errorResponse: buildForbiddenResponse(event, methods, permissionError),
    };
  }

  try {
    const organizationId = await resolveAuthorizedOrganizationId(client, {
      authUser,
      event,
      body,
      allowCrossOrgForRoles,
    });
    await applyRequestOrganizationContext(client, organizationId);
    return {
      authUser: { ...authUser, organizationId },
      organizationId,
    };
  } catch (error) {
    return {
      errorResponse: respond(
        event,
        error?.statusCode || 403,
        { error: error?.message || "Insufficient privileges." },
        { methods }
      ),
    };
  }
};

export const requireInternalUser = async (client, event, options = {}) =>
  requireScopedUser(client, event, options);

export const requireAdmin = async (client, event, options = {}) =>
  requireScopedUser(client, event, {
    ...options,
    roles: ["owner", "admin"],
    roleError: options.roleError || "Only owners and admins can access this resource.",
  });

export const requireManager = async (client, event, options = {}) =>
  requireScopedUser(client, event, {
    ...options,
    roles: ["owner", "admin", "manager"],
    roleError:
      options.roleError || "Only owners, admins, and managers can access this resource.",
  });

export const requirePermission = async (
  client,
  event,
  permission,
  options = {}
) =>
  requireScopedUser(client, event, {
    ...options,
    permission,
    permissionError:
      options.permissionError || "You do not have permission to access this resource.",
  });
