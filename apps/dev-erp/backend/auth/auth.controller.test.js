import assert from "node:assert/strict";
import test from "node:test";
import {
  createForgotPasswordHandler,
  createGetSessionHandler,
  createLoginHandler,
  createRefreshHandler,
} from "./auth.controller.js";

const createMockResponse = () => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };

  return response;
};

test("createForgotPasswordHandler requires an email address", async () => {
  let lookupCalled = false;
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique() {
          lookupCalled = true;
          return null;
        },
      },
    },
    async sendForgotPasswordEmail() {},
  });
  const res = createMockResponse();

  await handler({ body: {} }, res);

  assert.equal(lookupCalled, false);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: "Email is required to recover your login.",
  });
});

test("createLoginHandler rejects users without a role instead of throwing", async () => {
  const handler = createLoginHandler({
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 12,
            email: "person@example.com",
            password: "$2b$10$abcdefghijklmnopqrstuuD/9GQ6nY5wQf0P6lR9qvOB0fOkH1ZZK",
            status: "ACTIVE",
            role: null,
          };
        },
      },
    },
    bcrypt: {
      async compare() {
        throw new Error("compare should not run");
      },
    },
    buildToken() {
      throw new Error("buildToken should not run");
    },
    createCsrfToken() {
      throw new Error("createCsrfToken should not run");
    },
    setAuthCookies() {
      throw new Error("setAuthCookies should not run");
    },
  });
  const res = createMockResponse();

  await handler(
    {
      body: {
        email: "person@example.com",
        password: "secret",
      },
    },
    res
  );

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, {
    error: "Your account is not configured correctly. Contact an administrator.",
  });
});

test("createLoginHandler rejects users with invalid password state instead of throwing", async () => {
  const handler = createLoginHandler({
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 33,
            email: "person@example.com",
            password: null,
            status: "ACTIVE",
            role: {
              id: 4,
              name: "Admin",
              permissions: null,
            },
            organizationId: 2,
          };
        },
      },
    },
    bcrypt: {
      async compare() {
        throw new Error("Illegal arguments: string, object");
      },
    },
    buildToken() {
      throw new Error("buildToken should not run");
    },
    createCsrfToken() {
      throw new Error("createCsrfToken should not run");
    },
    setAuthCookies() {
      throw new Error("setAuthCookies should not run");
    },
  });
  const res = createMockResponse();

  await handler(
    {
      body: {
        email: "person@example.com",
        password: "secret",
      },
    },
    res
  );

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, {
    error: "Your account is not configured correctly. Contact an administrator.",
  });
});

test("createLoginHandler returns the CSRF token needed by a cross-site frontend", async () => {
  const cookieCalls = [];
  const handler = createLoginHandler({
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 71,
            email: "owner@example.com",
            password: "hashed-password",
            status: "ACTIVE",
            loginAttempts: 0,
            lockedUntil: null,
            organizationId: 4,
            fullName: "Owner Example",
            role: {
              id: 1,
              name: "Admin",
              permissions: { modules: ["invoicing"] },
            },
          };
        },
        async update() {},
      },
    },
    bcrypt: {
      async compare() {
        return true;
      },
    },
    buildToken() {
      return "access-token";
    },
    createCsrfToken() {
      return "csrf-token";
    },
    setAuthCookies(_res, payload) {
      cookieCalls.push(payload);
    },
  });
  const res = createMockResponse();

  await handler(
    {
      body: {
        email: "OWNER@example.com",
        password: "secret",
      },
    },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(cookieCalls, [{ token: "access-token", csrfToken: "csrf-token" }]);
  assert.equal(res.body.csrfToken, "csrf-token");
  assert.equal(res.body.user.email, "owner@example.com");
});

test("createGetSessionHandler returns the server-authoritative session user", async () => {
  const handler = createGetSessionHandler({
    prisma: {
      user: {
        async findUnique(options) {
          assert.deepEqual(options, {
            where: { id: 44 },
            include: { role: true },
          });
          return {
            id: 44,
            email: "owner@example.com",
            firstName: "Ada",
            lastName: "Lovelace",
            fullName: "Ada Lovelace",
            status: "ACTIVE",
            organizationId: 9,
            role: {
              id: 3,
              name: "Landlord",
              permissions: { modules: ["rent"] },
            },
          };
        },
      },
    },
  });
  const res = createMockResponse();

  await handler({ user: { userId: 44 } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    user: {
      id: 44,
      email: "owner@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      fullName: "Ada Lovelace",
      organizationId: 9,
      allowedModules: ["rent"],
      disabledModules: [],
      role: {
        id: 3,
        name: "Landlord",
        permissions: { modules: ["rent"] },
      },
    },
  });
});

test("createGetSessionHandler reflects current role permissions after role changes", async () => {
  const handler = createGetSessionHandler({
    prisma: {
      user: {
        async findUnique(options) {
          assert.deepEqual(options, {
            where: { id: 52 },
            include: { role: true },
          });
          return {
            id: 52,
            email: "changed@example.com",
            firstName: "Grace",
            lastName: "Hopper",
            fullName: "Grace Hopper",
            status: "ACTIVE",
            organizationId: 6,
            role: {
              id: 9,
              name: "Tenant",
              permissions: { modules: ["rent"] },
            },
          };
        },
      },
    },
  });
  const res = createMockResponse();

  await handler(
    {
      user: {
        userId: 52,
        roleName: "Admin",
        modules: ["accounting", "invoicing"],
      },
    },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.user.allowedModules, ["rent"]);
  assert.equal(res.body.user.role.name, "Tenant");
});

test("createGetSessionHandler rotates and returns a CSRF token when configured", async () => {
  const cookieCalls = [];
  const handler = createGetSessionHandler({
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 54,
            email: "csrf@example.com",
            firstName: "Csrf",
            lastName: "Owner",
            fullName: "Csrf Owner",
            status: "ACTIVE",
            organizationId: 8,
            role: {
              id: 2,
              name: "Admin",
              permissions: { modules: ["invoicing"] },
            },
          };
        },
      },
    },
    createCsrfToken() {
      return "session-csrf-token";
    },
    setCsrfCookie(_res, token) {
      cookieCalls.push(token);
    },
  });
  const res = createMockResponse();

  await handler({ user: { userId: 54 } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(cookieCalls, ["session-csrf-token"]);
  assert.equal(res.body.csrfToken, "session-csrf-token");
});

test("createRefreshHandler rotates the CSRF token for cross-site API replay", async () => {
  const authCookieCalls = [];
  const refreshCookieCalls = [];
  const handler = createRefreshHandler({
    prisma: {
      refreshToken: {
        async findUnique() {
          return {
            id: 5,
            userId: 88,
            expiresAt: new Date(Date.now() + 60_000),
            revokedAt: null,
          };
        },
        async update() {},
      },
      user: {
        async findUnique() {
          return {
            id: 88,
            status: "ACTIVE",
            organizationId: 3,
            role: { id: 1, name: "Admin", permissions: null },
          };
        },
      },
    },
    crypto: {
      createHash() {
        return {
          update() {
            return this;
          },
          digest() {
            return "refresh-token-hash";
          },
        };
      },
    },
    buildToken() {
      return "rotated-access-token";
    },
    setAuthCookies(_res, payload) {
      authCookieCalls.push(payload);
    },
    createCsrfToken() {
      return "rotated-csrf-token";
    },
    async issueRefreshToken() {
      return "rotated-refresh-token";
    },
    setRefreshCookie(_res, token) {
      refreshCookieCalls.push(token);
    },
    getCookieValue() {
      return "existing-refresh-token";
    },
    refreshCookieName: "refresh-cookie",
  });
  const res = createMockResponse();

  await handler({}, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, csrfToken: "rotated-csrf-token" });
  assert.deepEqual(refreshCookieCalls, ["rotated-refresh-token"]);
  assert.deepEqual(authCookieCalls, [
    { token: "rotated-access-token", csrfToken: "rotated-csrf-token" },
  ]);
});

test("createGetSessionHandler rejects users without organization scope", async () => {
  const handler = createGetSessionHandler({
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 61,
            email: "unscoped@example.com",
            firstName: "No",
            lastName: "Org",
            fullName: "No Org",
            status: "ACTIVE",
            organizationId: null,
            role: {
              id: 3,
              name: "Landlord",
              permissions: { modules: ["rent"] },
            },
          };
        },
      },
    },
  });
  const res = createMockResponse();

  await handler({ user: { userId: 61 } }, res);

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, {
    error: "Invalid or expired authentication session",
  });
});

test("createForgotPasswordHandler sends a reset email for an existing active user", async () => {
  const user = {
    id: 42,
    email: "person@example.com",
    firstName: "Ada",
    status: "ACTIVE",
  };
  const calls = [];
  const req = {
    body: {
      email: "PERSON@example.com",
    },
  };
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique(options) {
          calls.push({ type: "lookup", options });
          return user;
        },
      },
    },
    async sendForgotPasswordEmail(payload) {
      calls.push({ type: "send", payload });
    },
  });
  const res = createMockResponse();

  await handler(req, res);

  assert.deepEqual(calls[0], {
    type: "lookup",
    options: {
      where: { email: "person@example.com" },
    },
  });
  assert.deepEqual(calls[1], {
    type: "send",
    payload: { req, user },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: "If that address exists in our system, we will email you instructions shortly.",
    supportEmail: "admin@example.com",
  });
});

test("createForgotPasswordHandler returns the generic success response when the user is missing", async () => {
  let sendCalled = false;
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique() {
          return null;
        },
      },
    },
    async sendForgotPasswordEmail() {
      sendCalled = true;
    },
  });
  const res = createMockResponse();

  await handler({ body: { email: "missing@example.com" } }, res);

  assert.equal(sendCalled, false);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: "If that address exists in our system, we will email you instructions shortly.",
    supportEmail: "admin@example.com",
  });
});

test("createForgotPasswordHandler does not send reset emails for suspended users", async () => {
  let sendCalled = false;
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 7,
            email: "suspended@example.com",
            status: "SUSPENDED",
          };
        },
      },
    },
    async sendForgotPasswordEmail() {
      sendCalled = true;
    },
  });
  const res = createMockResponse();

  await handler({ body: { email: "suspended@example.com" } }, res);

  assert.equal(sendCalled, false);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: "If that address exists in our system, we will email you instructions shortly.",
    supportEmail: "admin@example.com",
  });
});

test("createForgotPasswordHandler keeps the response generic when delivery is rerouted", async () => {
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 8,
            email: "user@example.com",
            status: "ACTIVE",
          };
        },
      },
    },
    async sendForgotPasswordEmail() {
      return {
        resetRecipient: "admin@example.com",
        resetIntendedRecipient: "user@example.com",
        resetRerouted: true,
      };
    },
  });
  const res = createMockResponse();

  await handler({ body: { email: "user@example.com" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: "If that address exists in our system, we will email you instructions shortly.",
    supportEmail: "admin@example.com",
  });
});

test("createForgotPasswordHandler keeps the response generic when delivery fails", async () => {
  const handler = createForgotPasswordHandler({
    defaultAdminEmail: "admin@example.com",
    prisma: {
      user: {
        async findUnique() {
          return {
            id: 9,
            email: "user@example.com",
            status: "ACTIVE",
          };
        },
      },
    },
    async sendForgotPasswordEmail() {
      const error = new Error("RESEND request failed");
      error.statusCode = 502;
      throw error;
    },
  });
  const res = createMockResponse();

  await handler({ body: { email: "user@example.com" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: "If that address exists in our system, we will email you instructions shortly.",
    supportEmail: "admin@example.com",
  });
});
