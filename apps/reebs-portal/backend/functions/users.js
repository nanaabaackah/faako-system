/* eslint-disable no-undef */
// Filename: users.js
import { resolvePgSslConfig } from "../../runtimeEnv.js";
import { Client } from "pg";
import { hashPassword } from "../../utils/passwords.js";
import { isCrossSiteBrowserRequest, json } from "./_shared/http.js";
import {
  USER_GRANTABLE_PERMISSIONS,
  hasPermission,
  isSystemAdminUser,
} from "./_shared/accessControl.js";
import { createLogger } from "./_shared/logger.js";
import { requireUser } from "./_shared/userAuth.js";
import {
  revokeUserSessionsForUser,
} from "./_shared/userSessions.js";
import { getEventHeader, getEventIpAddress, writeAuditLog } from "./_shared/auditLog.js";
import { isSuperuserRole } from "./_shared/superuser.js";

const logger = createLogger("users");
const respond = (event, statusCode, body = {}) =>
  json(event, statusCode, body, { methods: "GET,POST,PUT,OPTIONS" });

export const cleanNamePart = (value) => (typeof value === "string" ? value.trim() : "");
const stripSpaces = (value) => cleanNamePart(value).replace(/\s+/g, "");
export const buildEmailFromNames = (firstName, lastName) => {
  const first = stripSpaces(firstName).toLowerCase();
  const last = stripSpaces(lastName).toLowerCase();
  if (!first || !last) return null;
  return `${first}_${last}@reebs.com`;
};
export const buildFullName = (firstName, lastName) => {
  return [cleanNamePart(firstName), cleanNamePart(lastName)].filter(Boolean).join(" ").trim();
};
const LEGACY_ROLE_ALIASES = {
  viewer: "staff",
  custodian: "staff",
  sales: "staff",
};
// Owner decision (25 Dec 2026): v1 has no Manager, Warehouse or Driver role. Asking
// for one is refused, not quietly saved as Staff; a stored label reads as Staff.
export const REMOVED_USER_ROLE_KEYS = new Set(["manager", "warehouse", "driver"]);
export const REMOVED_ROLE_ERROR =
  "Manager, Warehouse and Driver roles were removed in v1.0.0. Choose Owner, Admin, Staff or Water.";
export const isRemovedUserRole = (value) =>
  REMOVED_USER_ROLE_KEYS.has(String(value || "").trim().toLowerCase());
// "superuser" is deliberately missing: that role is only given by a reviewed
// migration, never through this API (RB-28).
export const VALID_USER_ROLE_KEYS = new Set([
  "owner",
  "admin",
  "staff",
  "water",
]);
export const normalizeRoleKey = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (REMOVED_USER_ROLE_KEYS.has(normalized)) return "staff";
  return LEGACY_ROLE_ALIASES[normalized] || normalized;
};
export const formatStoredRole = (value) => {
  const normalized = normalizeRoleKey(value);
  if (!normalized) return "";
  return `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}`;
};
const resolveRoleFilterKeys = (value) => {
  const normalized = normalizeRoleKey(value);
  if (!normalized) return [];
  if (normalized === "staff") {
    return ["staff", "viewer", "custodian", "sales", ...REMOVED_USER_ROLE_KEYS];
  }
  return [normalized];
};
const normalizeUserRecord = (row = {}, { limited = false } = {}) => {
  const normalized = {
    ...row,
    role: formatStoredRole(row.role),
  };
  if (!limited) return normalized;
  return {
    id: normalized.id,
    email: normalized.email,
    firstName: normalized.firstName,
    lastName: normalized.lastName,
    fullName: normalized.fullName,
    role: normalized.role,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
  };
};
const parsePermissionsInput = (value) => {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return null;
};

// Only the per-user switches in USER_GRANTABLE_PERMISSIONS are accepted (RB-07).
// Returns null when the input names none of them, so nothing is changed.
export const cleanPermissions = (value) => {
  const parsed = parsePermissionsInput(value);
  if (!parsed) return null;
  const picked = {};
  for (const key of USER_GRANTABLE_PERMISSIONS) {
    if (Object.prototype.hasOwnProperty.call(parsed, key)) picked[key] = parsed[key] === true;
  }
  return Object.keys(picked).length ? picked : null;
};

export const requiredUsersPermission = (method) =>
  String(method || "").toUpperCase() === "GET"
    ? "users:read"
    : "users:write";

export const canAccessUsersMethod = (user, method) => {
  const normalizedMethod = String(method || "").toUpperCase();
  if (isSystemAdminUser(user)) return true;
  return hasPermission(user, requiredUsersPermission(normalizedMethod));
};

const STANDARD_ASSIGNABLE_ROLES = new Set(["staff"]);
export const isValidUserPassword = (value) =>
  typeof value === "string" && value.trim().length >= 8;

export const canAssignUserRole = (requester, requestedRole) =>
  isSystemAdminUser(requester)
  || STANDARD_ASSIGNABLE_ROLES.has(normalizeRoleKey(requestedRole));

export async function handler(event) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204);
  }

  if (isCrossSiteBrowserRequest(event)) {
    return respond(event, 403, { error: "Cross-site requests are not allowed." });
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: resolvePgSslConfig(),
  });

  try {
    await client.connect();
    const method = event.httpMethod;
    let payload = null;
    if (method === "POST" || method === "PUT") {
      try {
        payload = JSON.parse(event.body || "{}");
      } catch {
        return respond(event, 400, { error: "Invalid JSON body." });
      }
    }

    const authUser = await requireUser(client, event);
    if (!authUser) {
      return respond(event, 401, { error: "Unauthorized" });
    }
    const organizationId = authUser.organizationId;
    const isSystemAdmin = isSystemAdminUser(authUser);
    if (!canAccessUsersMethod(authUser, method)) {
      return respond(event, 403, {
        error: "You do not have permission to manage users.",
      });
    }

    if (method === "POST") {
      const firstName = cleanNamePart(payload.firstName);
      const lastName = cleanNamePart(payload.lastName);
      const password = typeof payload.password === "string" ? payload.password.trim() : "";
      const roleKey = normalizeRoleKey(
        typeof payload.role === "string" && payload.role.trim() ? payload.role.trim() : "Staff"
      );
      const role = formatStoredRole(roleKey) || "Staff";
      const permissions = cleanPermissions(payload.permissions) || {};

      if (!firstName || !lastName) {
        return respond(event, 400, { error: "firstName and lastName are required." });
      }

      if (isRemovedUserRole(payload.role)) {
        return respond(event, 400, { error: REMOVED_ROLE_ERROR });
      }

      if (!VALID_USER_ROLE_KEYS.has(roleKey)) {
        return respond(event, 400, { error: "Invalid user role." });
      }

      if (!canAssignUserRole(authUser, roleKey)) {
        return respond(event, 403, {
          error: "Only a Superuser can assign Owner, Admin or Water roles.",
        });
      }

      if (Object.values(permissions).some((granted) => granted === true) && !isSystemAdmin) {
        return respond(event, 403, {
          error: "Only a Superuser can give per-user switches.",
        });
      }

      const email = buildEmailFromNames(firstName, lastName);
      const fullName = buildFullName(firstName, lastName);

      if (!email) {
        return respond(event, 400, { error: "Could not generate email from name." });
      }

      if (!password) {
        return respond(event, 400, { error: "Password is required." });
      }
      if (!isValidUserPassword(password)) {
        return respond(event, 400, { error: "Password must be at least 8 characters." });
      }

      try {
        const passwordHash = await hashPassword(password);
        const result = await client.query(
        `INSERT INTO "user" ("organizationId", "email", "password", "firstName", "lastName", "fullName", "role", permissions, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
           RETURNING id, email, "firstName", "lastName", "fullName", role, permissions, "createdAt", "updatedAt"`,
          [organizationId, email, passwordHash, firstName, lastName, fullName, role, permissions]
        );

        await writeAuditLog(client, {
          userId: authUser.id,
          organizationId,
          action: "USER_CREATED",
          targetType: "user",
          targetId: String(result.rows[0]?.id || ""),
          category: "access",
          severity: "info",
          status: "ok",
          summary: `Created a ${role} user account.`,
          actorLabel: authUser.fullName || authUser.email,
          requestId: getEventHeader(event, "x-request-id"),
          ipAddress: getEventIpAddress(event),
          metadata: { assignedRole: role },
        });

        return respond(event, 201, normalizeUserRecord(result.rows[0]));
      } catch (err) {
        if (err?.code === "23505") {
          return respond(event, 409, { error: "User already exists (duplicate email)." });
        }
        throw err;
      }
    }

    if (method === "PUT") {
      const id = Number(payload.id);
      if (!Number.isFinite(id)) {
        return respond(event, 400, { error: "User id is required." });
      }

      const firstNameRaw = payload.firstName;
      const lastNameRaw = payload.lastName;
      const firstName = firstNameRaw === undefined ? null : cleanNamePart(firstNameRaw);
      const lastName = lastNameRaw === undefined ? null : cleanNamePart(lastNameRaw);
      const requestedRole =
        typeof payload.role === "string" && payload.role.trim() ? payload.role.trim() : null;
      const parsedPermissions = cleanPermissions(payload.permissions);
      const requestedRoleNormalized = requestedRole ? normalizeRoleKey(requestedRole) : null;
      const role = requestedRoleNormalized ? formatStoredRole(requestedRoleNormalized) : null;
      const password = typeof payload.password === "string" ? payload.password.trim() : null;

      const existingRes = await client.query(
        `SELECT "firstName", "lastName", role
         FROM "user" WHERE id = $1 AND "organizationId" = $2`,
        [id, organizationId]
      );
      if (existingRes.rowCount === 0) {
        return respond(event, 404, { error: "User not found." });
      }

      const current = existingRes.rows[0];
      const nextFirstName = firstName === null ? current.firstName : firstName;
      const nextLastName = lastName === null ? current.lastName : lastName;

      // Only a Superuser can change a Superuser account: name, password, role or
      // switches (RB-28). Owners and Admins could otherwise take it over.
      if (isSuperuserRole(current.role) && !isSystemAdmin) {
        return respond(event, 403, { error: "Only a Superuser can change a Superuser account." });
      }

      const currentRoleNormalized = normalizeRoleKey(current.role);
      const wantsRoleChange =
        requestedRoleNormalized && requestedRoleNormalized !== currentRoleNormalized;
      if (wantsRoleChange && !isSystemAdmin) {
        return respond(event, 403, { error: "Only a Superuser can change roles." });
      }

      if (parsedPermissions !== null && !isSystemAdmin) {
        return respond(event, 403, {
          error: "Only a Superuser can change per-user switches.",
        });
      }

      if (isRemovedUserRole(requestedRole)) {
        return respond(event, 400, { error: REMOVED_ROLE_ERROR });
      }

      if (requestedRoleNormalized && !VALID_USER_ROLE_KEYS.has(requestedRoleNormalized)) {
        return respond(event, 400, { error: "Invalid user role." });
      }

      if (!nextFirstName || !nextLastName) {
        return respond(event, 400, { error: "Users must have both firstName and lastName." });
      }

      if (password && !isValidUserPassword(password)) {
        return respond(event, 400, { error: "Password must be at least 8 characters." });
      }

      const updates = [];
      const values = [];
      let index = 1;

      if (firstName !== null) {
        updates.push(`"firstName" = $${index++}`);
        values.push(nextFirstName);
      }

      if (lastName !== null) {
        updates.push(`"lastName" = $${index++}`);
        values.push(nextLastName);
      }

      if (firstName !== null || lastName !== null) {
        const newEmail = buildEmailFromNames(nextFirstName, nextLastName);
        const newFullName = buildFullName(nextFirstName, nextLastName);
        updates.push(`"email" = $${index++}`);
        values.push(newEmail);
        updates.push(`"fullName" = $${index++}`);
        values.push(newFullName);
      }

      if (role) {
        updates.push(`"role" = $${index++}`);
        values.push(role);
      }

      if (parsedPermissions !== null) {
        // Merge, so other keys already stored on the user are kept as they are.
        updates.push(`"permissions" = COALESCE("permissions", '{}'::jsonb) || $${index++}::jsonb`);
        values.push(JSON.stringify(parsedPermissions));
      }

      if (password) {
        const passwordHash = await hashPassword(password);
        updates.push(`"password" = $${index++}`);
        values.push(passwordHash);
      }

      updates.push(`"updatedAt" = NOW()`);

      if (updates.length === 1) {
        return respond(event, 400, { error: "No fields to update." });
      }

      values.push(id);
      values.push(organizationId);

      try {
        const result = await client.query(
          `UPDATE "user" SET ${updates.join(", ")}
           WHERE id = $${index} AND "organizationId" = $${index + 1}
           RETURNING id, email, "firstName", "lastName", "fullName", role, permissions, "createdAt", "updatedAt"`,
          values
        );

        if (result.rowCount === 0) {
          return respond(event, 404, { error: "User not found." });
        }

        if (password || wantsRoleChange || parsedPermissions !== null) {
          await revokeUserSessionsForUser(client, id, organizationId);
        }

        await writeAuditLog(client, {
          userId: authUser.id,
          organizationId,
          action: "USER_ACCESS_UPDATED",
          targetType: "user",
          targetId: String(id),
          category: "access",
          severity: wantsRoleChange || parsedPermissions !== null ? "warning" : "info",
          status: "ok",
          summary: "Updated a portal user account.",
          actorLabel: authUser.fullName || authUser.email,
          requestId: getEventHeader(event, "x-request-id"),
          ipAddress: getEventIpAddress(event),
          metadata: {
            roleChanged: Boolean(wantsRoleChange),
            permissionsChanged: parsedPermissions !== null,
            ...(parsedPermissions ? { grants: parsedPermissions } : {}),
            passwordChanged: Boolean(password),
          },
        });

        return respond(event, 200, normalizeUserRecord(result.rows[0]));
      } catch (err) {
        if (err?.code === "23505") {
          return respond(event, 409, { error: "Duplicate email." });
        }
        throw err;
      }
    }

    if (method !== "GET") {
      return respond(event, 405, { error: "Method Not Allowed" });
    }

    const requestedRoleFilter = event.queryStringParameters?.role || "";
    const effectiveRoleFilterKeys =
      resolveRoleFilterKeys(requestedRoleFilter);
    const values = [organizationId];
    const roleFilterClause = effectiveRoleFilterKeys.length
      ? ` AND LOWER(u.role) = ANY($2)`
      : "";
    if (effectiveRoleFilterKeys.length) {
      values.push(effectiveRoleFilterKeys);
    }

    const result = await client.query(
      `SELECT
         u.id,
         u.email,
         u."firstName",
         u."lastName",
         u."fullName",
         u.role,
         u.permissions,
         u."createdAt",
         u."updatedAt",
         COALESCE(session_meta."activeSessionCount", 0) AS "activeSessionCount",
         session_meta."lastSessionAt",
         COALESCE(session_meta.sessions, '[]'::json) AS sessions
         FROM "user" u
       LEFT JOIN LATERAL (
         SELECT
           (
             SELECT COUNT(*)::int
             FROM "userSession" us_count
             WHERE us_count."organizationId" = u."organizationId"
               AND us_count."userId" = u.id
               AND us_count."revokedAt" IS NULL
               AND us_count."expiresAt" > NOW()
           ) AS "activeSessionCount",
           (
             SELECT MAX(us_last."lastSeenAt")
             FROM "userSession" us_last
             WHERE us_last."organizationId" = u."organizationId"
               AND us_last."userId" = u.id
               AND us_last."revokedAt" IS NULL
               AND us_last."expiresAt" > NOW()
           ) AS "lastSessionAt",
           (
             SELECT JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', active.id,
                 'createdAt', active."createdAt",
                 'lastSeenAt', active."lastSeenAt",
                 'expiresAt', active."expiresAt",
                 'remember', active."remember",
                 'ipAddress', active."ipAddress",
                 'userAgent', active."userAgent"
               )
               ORDER BY active."lastSeenAt" DESC NULLS LAST, active."createdAt" DESC
             )
             FROM (
               SELECT
                 id,
                 "createdAt",
                 "lastSeenAt",
                 "expiresAt",
                 "remember",
                 "ipAddress",
                 "userAgent"
               FROM "userSession"
               WHERE "organizationId" = u."organizationId"
                 AND "userId" = u.id
                 AND "revokedAt" IS NULL
                 AND "expiresAt" > NOW()
               ORDER BY "lastSeenAt" DESC NULLS LAST, "createdAt" DESC
               LIMIT 5
             ) active
           ) AS sessions
       ) session_meta ON TRUE
       WHERE u."organizationId" = $1${roleFilterClause}
       ORDER BY u.id DESC`,
      values
    );

    return respond(
      event,
      200,
      (result.rows || []).map((row) => normalizeUserRecord(row))
    );
  } catch (err) {
    logger.error(
      {
        err,
        eventName: "users.request.failed",
        requestId: event?.requestId,
      },
      "REEBS users request failed"
    );
    return respond(event, 500, { error: "Unable to complete the users request." });
  } finally {
    await client.end().catch(() => {});
  }
}
