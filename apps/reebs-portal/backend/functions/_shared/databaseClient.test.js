import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { Client } from "pg";
import {
  createDatabaseClient,
  isDatabaseConnectionError,
  PooledDatabaseClient,
} from "./databaseClient.js";

test("database connection failures are identified without treating application errors as connection failures", () => {
  assert.equal(isDatabaseConnectionError(new Error("Connection terminated unexpectedly")), true);
  assert.equal(
    isDatabaseConnectionError(new Error("Client has encountered a connection error and is not queryable")),
    true
  );
  assert.equal(isDatabaseConnectionError({ code: "ECONNRESET", message: "reset" }), true);
  assert.equal(isDatabaseConnectionError(new Error("Invalid booking transition")), false);
});

test("database clients handle emitted socket errors instead of crashing the process", () => {
  const errors = [];
  const client = createDatabaseClient({
    component: "database-client-test",
    onConnectionError: (error) => errors.push(error),
  });
  const connectionError = new Error("Connection terminated unexpectedly");

  assert.doesNotThrow(() => client.emit("error", connectionError));
  assert.deepEqual(errors, [connectionError]);
});

const createFakePool = ({ failQuery = null } = {}) => {
  const pool = { checkouts: 0, released: [], queries: [] };
  pool.connect = async () => {
    pool.checkouts += 1;
    const connection = new EventEmitter();
    connection.query = async (text, values) => {
      pool.queries.push(String(text));
      if (failQuery && failQuery(String(text))) throw failQuery.error;
      return { rows: [], rowCount: 0, text, values };
    };
    connection.release = (destroy) => pool.released.push(destroy === true ? "closed" : "reused");
    return connection;
  };
  return pool;
};

test("a pooled client returns its connection after rolling back any open transaction", async () => {
  const pool = createFakePool();
  const client = new PooledDatabaseClient(pool);
  await client.connect();
  await client.query("SELECT 1");
  await client.end();
  assert.deepEqual(pool.queries, ["SELECT 1", "ROLLBACK"]);
  assert.deepEqual(pool.released, ["reused"]);
});

test("a connection that set the tenant context is closed, never reused", async () => {
  for (const sql of [
    "SELECT set_config('app.current_organization_id', $1, false)",
    "SELECT set_config('app.current_organization_id', $1, true)",
    "SELECT set_org_context($1)",
  ]) {
    const pool = createFakePool();
    const client = new PooledDatabaseClient(pool);
    await client.connect();
    await client.query({ text: sql, values: ["7"] });
    await client.end();
    assert.deepEqual(pool.released, ["closed"], sql);
    assert.equal(pool.queries.includes("ROLLBACK"), false);
  }
});

test("a failed tenant-context call leaves the connection reusable", async () => {
  const failQuery = (text) => text.includes("set_org_context");
  failQuery.error = Object.assign(new Error("function set_org_context(integer) does not exist"), { code: "42883" });
  const pool = createFakePool({ failQuery });
  const client = new PooledDatabaseClient(pool);
  await client.connect();
  await assert.rejects(() => client.query("SELECT set_org_context($1)", [1]), /does not exist/);
  await client.end();
  assert.deepEqual(pool.released, ["reused"]);
});

test("a connection that failed is closed instead of reused", async () => {
  const error = Object.assign(new Error("Connection terminated unexpectedly"), { code: "57P01" });
  const failQuery = (text) => text === "SELECT broken";
  failQuery.error = error;
  const pool = createFakePool({ failQuery });
  const client = new PooledDatabaseClient(pool);
  await client.connect();
  await assert.rejects(() => client.query("SELECT broken"), /terminated/);
  await client.end();
  assert.deepEqual(pool.released, ["closed"]);
});

test("an application error keeps the connection reusable", async () => {
  const failQuery = (text) => text === "SELECT bad";
  failQuery.error = Object.assign(new Error("duplicate key"), { code: "23505" });
  const pool = createFakePool({ failQuery });
  const client = new PooledDatabaseClient(pool);
  await client.connect();
  await assert.rejects(() => client.query("SELECT bad"), /duplicate key/);
  await client.end();
  assert.deepEqual(pool.released, ["reused"]);
});

test("end is safe twice, before connect, and stops later queries", async () => {
  const pool = createFakePool();
  const idle = new PooledDatabaseClient(pool);
  await idle.end();
  assert.equal(pool.checkouts, 0);

  const client = new PooledDatabaseClient(pool);
  await client.query("SELECT 1");
  await client.end();
  await client.end();
  assert.equal(pool.checkouts, 1);
  assert.deepEqual(pool.released, ["reused"]);
  await assert.rejects(() => client.query("SELECT 2"), /already been ended/);
});

test("a socket error on a borrowed connection reaches the handler and closes it", async () => {
  const pool = createFakePool();
  const errors = [];
  const client = new PooledDatabaseClient(pool);
  client.on("error", (error) => errors.push(error));
  const connection = await pool.connect();
  pool.checkouts -= 1;
  pool.connect = async () => { pool.checkouts += 1; return connection; };
  await client.connect();
  const socketError = new Error("Connection terminated unexpectedly");
  connection.emit("error", socketError);
  await client.end();
  assert.deepEqual(errors, [socketError]);
  assert.deepEqual(pool.released, ["closed"]);
});

test("REEBS_DB_POOL_DISABLED=true falls back to one connection per request", () => {
  const previous = process.env.REEBS_DB_POOL_DISABLED;
  process.env.REEBS_DB_POOL_DISABLED = "true";
  try {
    assert.ok(createDatabaseClient() instanceof Client);
  } finally {
    if (previous === undefined) delete process.env.REEBS_DB_POOL_DISABLED;
    else process.env.REEBS_DB_POOL_DISABLED = previous;
  }
  assert.ok(createDatabaseClient() instanceof PooledDatabaseClient);
});
