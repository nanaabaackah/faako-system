import { createDatabase, verifyDatabaseIdentity } from "../src/db/database.js";
import { createLogger } from "@faako/logger";
import { installProcessFailureHandlers } from "../src/security/process-failure.js";
import { safeErrorFields } from "../src/security/safe-error-log.js";
import { PublicationRepository } from "../src/content/publication.js";
import { PagesProvider, readPagesConfiguration } from "../src/content/pages-provider.js";
import { publishOne } from "../src/content/publication-worker.js";
import { MediaService } from "../src/media/service.js";
import { readR2Config, R2Store } from "../src/media/r2.js";
import { ArtifactArchive } from "../src/content/artifact-archive.js";
import { ReadinessError, verifyHostedDatabase, waitForHostedDatabase } from "../src/portal/readiness.js";
import { runPublicationLoop } from "../src/content/publication-loop.js";
import { readHostedPublicBuildSettings } from "../src/content/build.js";
import { activeApiSourceMatches } from "../src/content/source-identity.js";

const settings = readPagesConfiguration();
const logger = createLogger("twe-publication-worker", { environment: settings.environment });
installProcessFailureHandlers({ logger, service: "publication_worker" });
const pool = createDatabase();
const continuous = process.argv.includes("--continuous");
const controller = new AbortController();
if (continuous) for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => controller.abort());
try {
  const publicBuild = readHostedPublicBuildSettings();
  const organisationId = process.env.TWE_ORGANISATION_ID;
  await verifyDatabaseIdentity(pool, { environment: settings.environment, organisationId });
  await waitForHostedDatabase(() => verifyHostedDatabase(pool, { environment: settings.environment, organisationId }), {
    timeoutMs: continuous ? undefined : 0, signal: controller.signal,
    onWait: () => logger.info({ eventName: "publication.worker_waiting", reason: "migration_inventory_mismatch" }, "Waiting for this release's database migrations."),
  });
  const storage = readR2Config();
  const store = storage ? new R2Store(storage) : null;
  const publication = new PublicationRepository(pool, { organisationId, environment: settings.environment, sourceSha: settings.sourceSha });
  const workerOptions = {
    publication,
    media: new MediaService(pool, organisationId, store),
    archive: store ? new ArtifactArchive(store, { organisationId, environment: settings.environment }) : null,
    provider: new PagesProvider(settings),
    settings: { ...settings, ...publicBuild },
    sourceMatches: activeApiSourceMatches,
    logger,
  };
  const runOnce = () => publishOne(workerOptions);
  const result = continuous
    ? await runPublicationLoop({ runOnce, signal: controller.signal, logger,
      intervalMs: Number(process.env.TWE_PUBLICATION_POLL_INTERVAL_MS || 15_000) })
    : await runOnce();
  logger.info({ eventName: "publication.worker_completed", status: result.status, jobId: result.id }, "Publication worker completed.");
  // A one-shot diagnostic must still signal that reconciliation is blocked.
  // The continuous worker stays alive and polls safely instead of crashing.
  if (result.status === "failed" || (!continuous && ["recovery_required", "source_wait", "legal_review_required"].includes(result.status))) process.exitCode = 1;
} catch (error) {
  // A deploy that replaces a waiting worker is an ordinary stop.
  if (!controller.signal.aborted) {
    logger.error({ eventName: "publication.worker_failed", ...safeErrorFields(error), ...(error instanceof ReadinessError ? { reason: error.code } : {}) }, "Publication worker needs configuration or recovery review.");
    process.exitCode = 1;
  }
} finally { await pool.end(); }
