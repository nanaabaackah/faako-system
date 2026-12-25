/* eslint-disable no-undef */
import { resolvePgSslConfig } from "../../runtimeEnv.js";
import { Client } from "pg";
import { isCrossSiteBrowserRequest, json } from "./_shared/http.js";
import { canViewCostPrices } from "./_shared/accessControl.js";
import { isSuperuser, presentSessionUser } from "./_shared/superuser.js";

const toSessionUserFields = (row) => {
  const { isSuperuser: _flag, storedRole: _stored, ...fields } = presentSessionUser(row);
  return fields;
};
import {
  buildUserSessionCookie,
  getBearerUserTokenFromEvent,
  requireUser,
  verifyUserToken,
} from "./_shared/userAuth.js";

const respond = (event, statusCode, body = {}, extraHeaders = {}) =>
  json(event, statusCode, body, { methods: "GET, OPTIONS", extraHeaders });

export async function handler(event = {}) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204);
  }

  if (event.httpMethod !== "GET") {
    return respond(event, 405, { error: "Method not allowed." });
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

    const authUser = await requireUser(client, event);
    if (!authUser) {
      return respond(event, 401, { error: "Unauthorized" });
    }

    const result = await client.query(
      `SELECT
        id,
        "organizationId",
        role,
        email,
        "personalEmail",
        "firstName",
        "lastName",
        "fullName"
       FROM "user"
       WHERE id = $1
         AND "organizationId" = $2
       LIMIT 1`,
      [Number(authUser.id), Number(authUser.organizationId)],
    );

    if (result.rowCount === 0) {
      return respond(event, 401, { error: "Unauthorized" });
    }

    const bearerToken = getBearerUserTokenFromEvent(event);
    const bearerPayload = verifyUserToken(bearerToken);
    const remainingTtlMs = Number(bearerPayload?.exp || 0) - Date.now();
    const extraHeaders =
      bearerToken && remainingTtlMs > 0
        ? {
          "Set-Cookie": buildUserSessionCookie(event, bearerToken, {
            ttlMs: remainingTtlMs,
          }),
        }
        : {};

    return respond(event, 200, {
      // A Superuser is shown to the portal as an Owner plus capabilities.isSuperuser (RB-28).
      ...toSessionUserFields(result.rows[0]),
      authenticatedAt: authUser.sessionCreatedAt || null,
      sessionCreatedAt: authUser.sessionCreatedAt || null,
      sessionLastSeenAt: authUser.sessionLastSeenAt || null,
      // UX only: the API strips cost fields itself (RB-08).
      capabilities: {
        canViewCostPrices: canViewCostPrices(authUser),
        isSuperuser: isSuperuser(authUser),
      },
    }, extraHeaders);
  } catch (error) {
    console.error("Auth session check failed:", error);
    return respond(event, 500, { error: "Failed to validate session." });
  } finally {
    await client.end().catch(() => {});
  }
}
