import { clearWindowRateLimit } from "./requestRateLimit.js";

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
