import { applyWindowRateLimit, clearWindowRateLimit } from "./requestRateLimit.js";

// Failed sign-ins are counted per account in a rolling rate-limit window, so
// old mistakes stop counting. The "user" columns mirror the current state.
export const LOGIN_FAILURE_SCOPE = "login:failures:user";
export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

export const clearLoginLockout = async (client, userId) => {
  await client.query(
    `UPDATE "user" SET "loginAttempts" = 0, "lockedUntil" = NULL WHERE id = $1`,
    [userId]
  );
  await clearWindowRateLimit(client, { scope: LOGIN_FAILURE_SCOPE, identifier: String(userId) });
};

// Records one wrong password and locks the account at the fifth failure inside
// the same 15-minute window. The lock outlasts that window, so the count starts
// again from zero once the lock ends.
export const recordFailedLogin = async (client, userId, { now = Date.now() } = {}) => {
  const window = await applyWindowRateLimit(client, {
    scope: LOGIN_FAILURE_SCOPE,
    identifier: String(userId),
    limit: LOGIN_FAILURE_LIMIT,
    windowMs: LOGIN_LOCKOUT_MS,
    now,
  });
  const attempts = window.hitCount;
  const locked = attempts >= LOGIN_FAILURE_LIMIT;
  const lockedUntil = locked ? new Date(now + LOGIN_LOCKOUT_MS) : null;
  await client.query(
    `UPDATE "user" SET "loginAttempts" = $1, "lockedUntil" = $2 WHERE id = $3`,
    [attempts, lockedUntil, userId]
  );
  return { attempts, locked, lockedUntil };
};
