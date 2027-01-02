import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { access } from "node:fs/promises";
import { createApp, createLimiter } from "./app.js";
import { readNotificationConfig, ResendSender } from "./notifications/resend.js";
import { readResendWebhookSecret, ResendDeliveryEvents } from "./notifications/resend-webhook.js";
import { ExchangeRateApiProvider } from "./currency/provider.js";
import { CurrencyService } from "./currency/service.js";
import { FileLeadRepository } from "./crm/repository.js";
import { EstimatorService } from "./estimator/service.js";
import { createLogger } from "@faako/logger";
import { installProcessFailureHandlers } from "./security/process-failure.js";
import { readConfig, assertLocalFoundation } from "./config.js";
import { createDatabase } from "./db/database.js";
import { PostgresLeadRepository } from "./db/repository.js";
import { readAccessConfig } from "./auth/access-config.js";
import { createAccessVerifier } from "./auth/access.js";
import { Administration } from "./auth/administration.js";
import { administrationRoutes } from "./auth/administration-routes.js";
import { TutorialService } from "./onboarding/service.js";
import { tutorialRoutes } from "./onboarding/routes.js";
import { Invitations } from "./onboarding/invitations.js";
import { invitationRoutes } from "./onboarding/invitation-routes.js";
import { AccountPromotion, readAccountPromotionConfig, accountPromotionConfigIssue } from "./onboarding/account-promotion.js";
import { accountPromotionRoutes } from "./onboarding/account-promotion-routes.js";
import { readInvitationDeliveryConfig } from "./onboarding/invitation-email.js";
import { PostgresAuthStore } from "./auth/store.js";
import { createStaffAuth } from "./auth/routes.js";
import { ContentRepository } from "./content/repository.js";
import { PublicationRepository } from "./content/publication.js";
import { railwaySourceSha } from "./content/source-identity.js";
import { PreviewService } from "./content/preview.js";
import { MediaService } from "./media/service.js";
import { startDriveSync } from "./media/sync.js";
import { readR2Config, R2Store } from "./media/r2.js";
import { readDriveConfig, DriveReader } from "./media/drive.js";
import { prepareHostedStartup } from "./staging-startup.js";
import { readHostedPrerequisites, readinessFailureCode } from "./portal/readiness.js";
import { createTurnstileVerifier } from "./enquiries/turnstile.js";
import { createContinuationLinks, readContinuationConfig } from "./enquiries/continuation-links.js";
import { TravelPlanRepository } from "./travel-plans/repository.js";
import { createProposalCapabilities, readProposalLinkConfig } from "./travel-plans/proposal-capabilities.js";
import { ProposalClient, readProposalClientSettings } from "./travel-plans/proposal-client.js";
import { TravelPackClient } from "./travel-plans/pack-client.js";
import { readFeedbackConfig } from "./feedback/config.js";
import { createFeedbackCapabilities } from "./feedback/capabilities.js";
import { FeedbackRepository } from "./feedback/repository.js";
import { WebsiteReviews } from "./feedback/reviews.js";
import { RetentionService } from "./retention/service.js";
import { createPackCapabilities } from "./travel-plans/pack-capabilities.js";
import { readPackDeliveryConfig } from "./travel-plans/pack-outbox.js";

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { environment, deployed, allowedOrigins, port, trustedProxyHops } = readConfig();
if (deployed) readHostedPrerequisites(process.env);
else assertLocalFoundation(environment);
const logger = createLogger("travel-with-ease-api", { environment });
installProcessFailureHandlers({ logger, service: "api" });

const configuration = JSON.parse(readFileSync(path.join(directory, "config", "estimator.json"), "utf8"));
const currencies = JSON.parse(readFileSync(path.join(directory, "config", "currencies.json"), "utf8"));

const provider = new ExchangeRateApiProvider({
  ...(process.env.EXCHANGE_RATE_API_BASE_URL ? { baseUrl: process.env.EXCHANGE_RATE_API_BASE_URL } : {}),
  apiKey: process.env.EXCHANGE_RATE_API_KEY,
  timeoutMs: Number(process.env.EXCHANGE_RATE_TIMEOUT_MS || 5000),
});
const currencyService = new CurrencyService({ provider, supportedCurrencies: currencies.filter((currency) => currency.enabled).map((currency) => currency.code), ttlMs: Number(process.env.EXCHANGE_RATE_CACHE_TTL_SECONDS || 21600) * 1000 });
const pool = process.env.DATABASE_URL ? createDatabase(process.env, "DATABASE_URL", logger) : null;
let startupReceipt;
if (deployed) {
  try {
    if (!pool) throw new Error("Hosted startup requires PostgreSQL.");
    startupReceipt = await prepareHostedStartup(process.env, pool);
  } catch (error) {
    await pool?.end();
    const reason = readinessFailureCode(error);
    logger.error({ eventName: "hosted.preflight.failed", reason }, `Hosted startup denied (${reason}): check runtime database configuration, identity, role and migrations.`);
    process.exit(1);
  }
}
const repository = pool
  ? new PostgresLeadRepository(pool, { environment, organisationId: process.env.TWE_ORGANISATION_ID })
  : new FileLeadRepository(process.env.TWE_LOCAL_DATA_FILE || path.join(directory, "data", "development.json"));
if (pool) await repository.ready();
const authSettings = readAccessConfig();
const accessVerifier = authSettings ? createAccessVerifier(authSettings) : null;
// The build packages the Vite CMS inside this API workspace for Railway runtime.
const portalDist = path.join(directory, "dist", "cms");
if (deployed) await access(path.join(portalDist, "index.html"));
if (authSettings && !pool) throw new Error("Staff authentication requires PostgreSQL.");
if (authSettings && !allowedOrigins.includes(authSettings.portalOrigin)) throw new Error("The staff portal origin must be explicitly allowed.");
const administration = pool && authSettings ? new Administration(pool, process.env.TWE_ORGANISATION_ID, authSettings, environment) : null;
const staffAuth = createStaffAuth({
  administration,
  settings: authSettings, provider: accessVerifier,
  store: pool ? new PostgresAuthStore(pool, process.env.TWE_ORGANISATION_ID) : null,
  limiter: createLimiter({ limit: 10, windowMs: 300_000 }), logger,
});
if (administration) staffAuth.administrationRouter = administrationRoutes(administration, staffAuth);
if (pool && authSettings) staffAuth.router.use(tutorialRoutes(new TutorialService(pool, process.env.TWE_ORGANISATION_ID), staffAuth));
if (pool && authSettings?.mode === "cloudflare_access") {
  const promotion = new AccountPromotion(pool, process.env.TWE_ORGANISATION_ID, authSettings, environment, readAccountPromotionConfig(process.env), accountPromotionConfigIssue(process.env));
  staffAuth.router.use(invitationRoutes(new Invitations(pool, process.env.TWE_ORGANISATION_ID, authSettings, environment, process.env.TWE_SETUP_OPERATOR_SUBJECT, readInvitationDeliveryConfig(process.env), { subject: process.env.TWE_INITIAL_SUPERADMIN_SUBJECT, expiresAt: process.env.TWE_INITIAL_SUPERADMIN_EXPIRES_AT, approvalReference: process.env.TWE_INITIAL_SUPERADMIN_APPROVAL_REF }, promotion), staffAuth));
  staffAuth.router.use(accountPromotionRoutes(promotion, staffAuth));
}
const contentRepository = pool ? new ContentRepository(pool, process.env.TWE_ORGANISATION_ID) : null;
const travelPlanRepository = pool ? new TravelPlanRepository(pool, process.env.TWE_ORGANISATION_ID) : null;
const publicationRepository = pool ? new PublicationRepository(pool, { organisationId: process.env.TWE_ORGANISATION_ID, environment, sourceSha: railwaySourceSha(process.env) }) : null;
const mediaSettings = readR2Config();
if (mediaSettings && !pool) throw new Error("Media storage requires PostgreSQL.");
let driveReader = null;
try {
  const settings = readDriveConfig();
  if (settings && pool && mediaSettings) driveReader = new DriveReader(settings);
} catch {
  // Optional media integration must not take staff login or enquiries offline.
  logger.warn({ eventName: "media.drive_configuration_invalid" }, "Google Drive media import is unavailable; review its server-only configuration.");
}
const mediaService = pool ? new MediaService(pool, process.env.TWE_ORGANISATION_ID, mediaSettings ? new R2Store(mediaSettings) : null, logger, driveReader) : null;
const previewService = pool && process.env.TWE_CMS_PREVIEW_ENABLED === "true" ? new PreviewService({
  repository: contentRepository, media: mediaService, organisationId: process.env.TWE_ORGANISATION_ID,
  environment, siteOrigin: process.env.TWE_PUBLIC_SITE_ORIGIN || (environment === "production" ? "https://travelwitheasegh.com" : "https://staging.travelwitheasegh.com"),
  apiOrigin: process.env.TWE_PUBLIC_API_ORIGIN || "",
}) : null;
const continuationSettings = readContinuationConfig(process.env);
const continuationLinks = continuationSettings ? createContinuationLinks(continuationSettings) : null;
const resendWebhookSecret = readResendWebhookSecret(process.env);
let proposalClient=null;
try {
  if (pool && readProposalClientSettings(process.env)) {
    const linkConfig=readProposalLinkConfig(process.env), notificationConfig=readNotificationConfig(process.env);
    if (!linkConfig || !notificationConfig || linkConfig.environment!==environment || notificationConfig.environment!==environment) throw new Error("Proposal client configuration incomplete.");
    proposalClient=new ProposalClient(pool,process.env.TWE_ORGANISATION_ID,environment,createProposalCapabilities(linkConfig),linkConfig.key,new ResendSender(notificationConfig));
  }
} catch { logger.warn({eventName:"proposal.client_configuration_invalid"},"Optional private proposal client disabled"); }
let packClient=null;
try {
  const linkConfig=readPackDeliveryConfig(process.env);
  if (pool && linkConfig) {
    const notificationConfig=readNotificationConfig(process.env);
    if (!notificationConfig || linkConfig.environment!==environment || notificationConfig.environment!==environment) throw new Error("Travel pack client configuration incomplete.");
    // No document store during document-free staging acceptance.
    packClient=new TravelPackClient(pool,process.env.TWE_ORGANISATION_ID,environment,createPackCapabilities(linkConfig),linkConfig.key,new ResendSender(notificationConfig),null,mediaService);
  }
} catch { logger.warn({eventName:"travel_pack.client_configuration_invalid"},"Optional private travel pack client disabled"); }
// Staff can always see feedback and settings; links and emails need the
// feedback secret and TWE_FEEDBACK_ENABLED=true.
let feedbackRepository=null;
if (pool) {
  let capabilities=null;
  try {
    const feedbackConfig=readFeedbackConfig(process.env);
    if (feedbackConfig && feedbackConfig.environment!==environment) throw new Error("Feedback environment mismatch.");
    capabilities=feedbackConfig?createFeedbackCapabilities(feedbackConfig):null;
  } catch { logger.warn({eventName:"feedback.configuration_invalid"},"Optional feedback links disabled"); }
  feedbackRepository=new FeedbackRepository(pool,process.env.TWE_ORGANISATION_ID,environment,{capabilities});
  if (packClient && capabilities) packClient.feedbackRepository=feedbackRepository;
}
const feedbackReviews=feedbackRepository&&contentRepository?new WebsiteReviews({pool,organisationId:process.env.TWE_ORGANISATION_ID,environment,content:contentRepository,publication:publicationRepository}):null;
// Staff see what retention would change; only the worker runs it.
const retentionService=pool?new RetentionService(pool,process.env.TWE_ORGANISATION_ID,environment,{enabled:process.env.TWE_RETENTION_ENABLED==="true"}):null;
const app = createApp({ proposalClient, packClient, feedbackRepository, feedbackReviews, retentionService, repository, currencyService, estimatorService: new EstimatorService({ currencyService, configuration }), contentRepository, publicationRepository, previewService, mediaService, travelPlanRepository, allowedOrigins, staffAuth, startupReceipt, environment, logger,
  resendWebhook: resendWebhookSecret && pool ? { secret: resendWebhookSecret, delivery: new ResendDeliveryEvents(pool, process.env.TWE_ORGANISATION_ID, environment) } : null,
  trustedProxyHops,
  continuationLinks,
  templateTestSenderFactory: () => {
    if (!["staging", "production"].includes(environment)) return null;
    try {
      const config = readNotificationConfig(process.env);
      return config && config.environment === environment ? new ResendSender(config) : null;
    } catch { return null; }
  },
  turnstileVerifier: createTurnstileVerifier({
    secret: process.env.TWE_TURNSTILE_SECRET_KEY, environment,
  }),
  portal: deployed ? { settings: authSettings, verifier: accessVerifier, distDirectory: portalDist } : null,
});
const server = app.listen(port, deployed ? undefined : "127.0.0.1", () => logger.info({ port, environment }, "API listening"));
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
// Optional, bounded background work in the existing API; no extra Railway service.
const driveSync = deployed && process.env.TWE_DRIVE_SYNC_ENABLED === "true" && mediaService?.drive && mediaSettings
  ? startDriveSync({ service: mediaService, pool, logger })
  : null;
if (mediaService && !driveSync) mediaService.syncStatus = () => ({ enabled: false });
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
  driveSync?.stop();
  server.close(async () => { await driveSync?.done(); if (pool) await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
});
