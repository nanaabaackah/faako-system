import { EventEmitter } from "node:events";
import { Client, Pool } from "pg";
import { resolvePgSslConfig } from "../../../runtimeEnv.js";
import { createLogger } from "./logger.js";

const CONNECTION_ERROR_CODES = new Set([
  "08000",
  "08003",
  "08006",
  "57P01",
  "57P02",
  "57P03",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
]);

const CONNECTION_ERROR_PATTERN =
  /connection (?:terminated|closed|error)|connection is not queryable|server closed the connection|socket hang up/i;

export const isDatabaseConnectionError = (error) => {
  const code = String(error?.code || "").trim().toUpperCase();
  const message = String(error?.message || error || "").trim();
  return CONNECTION_ERROR_CODES.has(code) || CONNECTION_ERROR_PATTERN.test(message);
};

// Tenant context for row-level security. Once a connection has set it, Postgres
// keeps an empty value rather than none, even after RESET ALL or DISCARD ALL, and
// the forced policies then fail their integer cast instead of matching no rows.
// Such a connection is therefore closed instead of being reused.
const TENANT_CONTEXT_PATTERN = /app\.current_organization_id|set_org_context/i;

const readPositiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const isDatabasePoolEnabled = () =>
  String(process.env.REEBS_DB_POOL_DISABLED || "").trim().toLowerCase() !== "true";

const poolLogger = createLogger("database-pool");
let sharedPool = null;

export const getDatabasePool = () => {
  if (!sharedPool) {
    sharedPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: resolvePgSslConfig(),
      max: readPositiveInteger(process.env.REEBS_DB_POOL_MAX, 10),
      idleTimeoutMillis: readPositiveInteger(process.env.REEBS_DB_POOL_IDLE_MS, 30_000),
      connectionTimeoutMillis: readPositiveInteger(process.env.REEBS_DB_POOL_CONNECT_TIMEOUT_MS, 10_000),
      allowExitOnIdle: true,
      application_name: "reebs-api",
    });
    // An idle connection can fail (for example a Railway restart); the pool drops it.
    sharedPool.on("error", (error) => {
      poolLogger.error({
        err: error,
        code: error?.code || undefined,
        recoverable: isDatabaseConnectionError(error),
        eventName: "database.pool.idle_client_error",
      }, "Idle pooled database connection failed");
    });
  }
  return sharedPool;
};

export const closeDatabasePool = async () => {
  const pool = sharedPool;
  sharedPool = null;
  if (pool) await pool.end();
};

const queryText = (query) => (typeof query === "string" ? query : String(query?.text || ""));

/**
 * Looks like a pg Client to handlers (connect, query, end, on), but borrows a
 * connection from the shared pool on connect and gives it back on end.
 */
export class PooledDatabaseClient extends EventEmitter {
  #pool;
  #client = null;
  #connecting = null;
  #ended = false;
  #discard = false;
  #forwardError = (error) => {
    this.#discard = true;
    this.emit("error", error);
  };

  constructor(pool) {
    super();
    this.#pool = pool;
  }

  async connect() {
    if (this.#ended) throw new Error("Database client has already been ended.");
    if (this.#client) return;
    if (!this.#connecting) {
      this.#connecting = this.#pool.connect().then((client) => {
        client.on("error", this.#forwardError);
        if (this.#ended) {
          client.off("error", this.#forwardError);
          client.release(true);
          return;
        }
        this.#client = client;
      });
    }
    await this.#connecting;
  }

  async query(...args) {
    if (!this.#client) await this.connect();
    if (!this.#client) throw new Error("Database client has already been ended.");
    try {
      const result = await this.#client.query(...args);
      // Only a statement that succeeded can have set the context. The portal calls
      // set_org_context on many reads, and where that function does not exist the
      // call fails without changing the session, so the connection stays reusable.
      if (TENANT_CONTEXT_PATTERN.test(queryText(args[0]))) this.#discard = true;
      return result;
    } catch (error) {
      if (isDatabaseConnectionError(error)) this.#discard = true;
      throw error;
    }
  }

  async end() {
    if (this.#ended) return;
    this.#ended = true;
    await this.#connecting?.catch(() => {});
    const client = this.#client;
    this.#client = null;
    if (!client) return;
    if (!this.#discard) {
      // A handler that returned mid-transaction must not hand an open transaction
      // to the next request. Outside a transaction this is a harmless warning.
      try {
        await client.query("ROLLBACK");
      } catch {
        this.#discard = true;
      }
    }
    client.off("error", this.#forwardError);
    client.release(this.#discard ? true : undefined);
  }
}

export const createDatabaseClient = ({ component = "database-client", onConnectionError } = {}) => {
  const client = isDatabasePoolEnabled()
    ? new PooledDatabaseClient(getDatabasePool())
    : new Client({
      connectionString: process.env.DATABASE_URL,
      ssl: resolvePgSslConfig(),
    });
  const logger = createLogger(component);

  client.on("error", (error) => {
    if (typeof onConnectionError === "function") {
      onConnectionError(error);
      return;
    }
    logger.error({
      err: error,
      code: error?.code || undefined,
      recoverable: isDatabaseConnectionError(error),
      eventName: "database.client.connection_error",
    }, "Database client connection failed");
  });

  return client;
};
