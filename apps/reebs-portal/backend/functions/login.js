/* eslint-disable no-undef */
import { createLogger } from "./_shared/logger.js";
import { resolvePgSslConfig } from "../../runtimeEnv.js";

const logger = createLogger("reebs:login");
import { Client } from "pg";
import { hashPassword, verifyPassword } from "../../utils/passwords.js";
import { isCrossSiteBrowserRequest, json } from "./_shared/http.js";
import { buildUserSessionCookie, signUserToken } from "./_shared/userAuth.js";
import { getEventIpAddress, writeAuditLog } from "./_shared/auditLog.js";
import { toReebsSessionUserDto } from "@faako/api-contracts/reebs";
import { canViewCostPrices } from "./_shared/accessControl.js";
import { isSuperuser, presentSessionUser } from "./_shared/superuser.js";
import { reebsLoginInputSchema, validationIssues } from "@faako/validation";
import {
  createUserSession,
  USER_SESSION_TTL_MS,
} from "./_shared/userSessions.js";
import { applyWindowRateLimit, getRequestClientIp } from "./_shared/requestRateLimit.js";
import { clearLoginLockout, recordFailedLogin } from "./_shared/loginLockout.js";
const SESSION_ONLY_TTL_MS = 1000 * 60 * 60 * 12;

const respond = (event, statusCode, payload = {}, extraHeaders = {}) =>
  json(event, statusCode, payload, { methods: "POST, OPTIONS", extraHeaders });

// A Superuser signs in as an Owner plus capabilities.isSuperuser (RB-28).
export const toSafeLoginUser = (user = {}) => toReebsSessionUserDto(presentSessionUser(user));

export const buildSuccessfulLoginResponse = (
  event,
  { user, session, token, sessionTtlMs }
) => respond(event, 200, {
  ...toSafeLoginUser(user),
  authenticatedAt: session.createdAt,
  sessionCreatedAt: session.createdAt,
  sessionLastSeenAt: session.lastSeenAt,
  expiresInHours: Math.round(sessionTtlMs / (1000 * 60 * 60)),
  // UX only, as in authSession: the API strips cost fields itself (RB-08).
  capabilities: {
    canViewCostPrices: canViewCostPrices(presentSessionUser(user)),
    isSuperuser: isSuperuser(user),
  },
}, {
  "Set-Cookie": buildUserSessionCookie(event, token, { ttlMs: sessionTtlMs }),
});

export async function handler(event) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204);
  }

  if (event.httpMethod !== "POST") {
    return respond(event, 405, { error: "Method not allowed" });
  }

  if (isCrossSiteBrowserRequest(event)) {
    return respond(event, 403, { error: "Cross-site requests are not allowed." });
  }

  const input = (() => {
    try {
      return JSON.parse(event.body || "{}");
    } catch {
      return {};
    }
  })();
  const parsedInput = reebsLoginInputSchema.safeParse(input);
  if (!parsedInput.success) {
    return respond(event, 400, {
      error: "Email/username and password are required.",
      issues: validationIssues(parsedInput.error),
    });
  }
  const { email, password, remember } = parsedInput.data;

  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const normalizedPassword = typeof password === "string" ? password.trim() : "";
  const isUsernameOnly = normalizedEmail && !normalizedEmail.includes("@");
  const rememberSession = remember !== false;
  const sessionTtlMs = rememberSession ? USER_SESSION_TTL_MS : SESSION_ONLY_TTL_MS;

  if (!normalizedEmail || !normalizedPassword) {
    return respond(event, 400, { error: "Email/username and password are required." });
  }
  if (normalizedEmail.length > 254 || normalizedPassword.length > 1024) {
    return respond(event, 400, { error: "Invalid credentials." });
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: resolvePgSslConfig(),
  });

  try {
    await client.connect();
    const requestLimit = await applyWindowRateLimit(client, {
      scope: "login:ip",
      identifier: getRequestClientIp(event),
      limit: 20,
      windowMs: 15 * 60 * 1000,
    });
    if (!requestLimit.allowed) {
      return respond(event, 429, {
        error: "Too many login attempts. Try again later.",
        retryAfterSeconds: requestLimit.retryAfterSeconds,
      }, { "Retry-After": String(requestLimit.retryAfterSeconds) });
    }
    const result = isUsernameOnly
      ? await client.query(
        `SELECT id, "firstName", "lastName", "fullName", email, "personalEmail", role, "organizationId", permissions, password, "loginAttempts", "lockedUntil"
         FROM "user"
         WHERE SPLIT_PART(LOWER(email), '@', 1) = $1
         LIMIT 1`,
        [normalizedEmail]
      )
      : await client.query(
        `SELECT id, "firstName", "lastName", "fullName", email, "personalEmail", role, "organizationId", permissions, password, "loginAttempts", "lockedUntil"
         FROM "user"
         WHERE LOWER(email) = $1
         LIMIT 1`,
        [normalizedEmail]
      );

    const user = result.rows[0];
    if (!user) {
      return respond(event, 401, { error: "Invalid credentials." });
    }

    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      const retryAfterSec = Math.ceil((new Date(user.lockedUntil) - Date.now()) / 1000);
      return respond(event, 429, { error: "Too many failed login attempts. Try again later." }, {
        "Retry-After": String(retryAfterSec),
      });
    }

    const { isValid, needsRehash } = await verifyPassword(normalizedPassword, user.password);
    if (!isValid) {
      const { attempts: newAttempts, locked: shouldLock } = await recordFailedLogin(client, user.id);
      await writeAuditLog(client, {
        userId: user.id,
        organizationId: user.organizationId ?? null,
        action: "LOGIN_FAILED",
        source: "auth",
        category: "access",
        severity: shouldLock ? "warning" : "info",
        status: "failed",
        summary: shouldLock
          ? "Login failed and the account was temporarily locked."
          : "Login failed.",
        actorLabel: user.fullName || user.email,
        metadata: { attempts: newAttempts, locked: shouldLock },
        ipAddress: getEventIpAddress(event),
      });
      return respond(event, 401, { error: "Invalid credentials." });
    }

    if (needsRehash) {
      try {
        const newHash = await hashPassword(normalizedPassword);
        await client.query(
          `UPDATE "user" SET "password" = $1, "updatedAt" = NOW() WHERE id = $2`,
          [newHash, user.id]
        );
      } catch (err) {
        logger.warn({ userId: user.id, err }, "Password rehash failed");
      }
    }

    await clearLoginLockout(client, user.id);

    const session = await createUserSession(client, {
      organizationId: user.organizationId,
      userId: user.id,
      event,
      remember: rememberSession,
      ttlMs: sessionTtlMs,
    });
    const token = signUserToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      sessionTokenId: session.sessionTokenId,
    }, sessionTtlMs);
    if (!token) {
      return respond(event, 500, { error: "Auth secret is not configured." });
    }

    await writeAuditLog(client, {
      userId: user.id,
      organizationId: user.organizationId ?? null,
      action: "LOGIN_SUCCESS",
      source: "auth",
      category: "access",
      severity: "info",
      status: "ok",
      summary: "User logged in successfully.",
      actorLabel: user.fullName || user.email,
      ipAddress: getEventIpAddress(event),
    });

    return buildSuccessfulLoginResponse(event, {
      user,
      session,
      token,
      sessionTtlMs,
    });
  } catch (err) {
    logger.error({ err }, "Login error");
    return respond(event, 500, { error: "Login failed. Please try again." });
  } finally {
    await client.end().catch(() => {});
  }
}
