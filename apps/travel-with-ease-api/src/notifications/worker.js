import { readConfig } from "../config.js";
import { createDatabase, verifyDatabaseIdentity } from "../db/database.js";
import { createLogger } from "@faako/logger";
import { installProcessFailureHandlers } from "../security/process-failure.js";
import { safeErrorFields } from "../security/safe-error-log.js";
import { readNotificationConfig, ResendSender } from "./resend.js";
import { NotificationOutbox, deliverOne } from "./outbox.js";
import { ReviewNotificationOutbox, deliverOneReviewNotification } from "./review-notifications.js";
import { EmailTemplates } from "./templates.js";
import { ReadinessError, verifyHostedDatabase, waitForHostedDatabase } from "../portal/readiness.js";
import { runNotificationLoop } from "./loop.js";
import { InvitationDeliveryOutbox, InvitationEmailSender, deliverOneInvitation } from "./invitations.js";
import { readInvitationDeliveryConfig, readInvitationPortalOrigin } from "../onboarding/invitation-email.js";
import { createContinuationLinks, readContinuationConfig } from "../enquiries/continuation-links.js";
import { proposalDeliveryConfig, createProposalOutbox, deliverOneProposal } from "../travel-plans/proposal-delivery.js";
import { readPackDeliveryConfig, createPackOutbox, deliverOnePack } from "../travel-plans/pack-outbox.js";
import { clearExpiredVerificationCodes } from "../travel-plans/retention.js";
import { RetentionService } from "../retention/service.js";
import { readR2Config, R2Store } from "../media/r2.js";
import { readFeedbackConfig } from "../feedback/config.js";
import { createFeedbackCapabilities } from "../feedback/capabilities.js";
import { FeedbackRepository } from "../feedback/repository.js";
import { FeedbackOutbox, deliverOneFeedback } from "../feedback/outbox.js";
import { QuestionnaireInvitationOutbox, deliverOneQuestionnaireInvitation } from "../enquiries/questionnaire-invitations.js";
import { OverpaymentNoticeOutbox, deliverOneOverpaymentNotice } from "../travel-plans/overpayment-notices.js";
import { TripAutoComplete } from "../travel-plans/autocomplete.js";
import { TripCloseoutDigestOutbox, deliverOneTripCloseoutDigest } from "../travel-plans/closeout-digest.js";

const continuous = process.argv[2] === "--continuous";
if (process.argv.slice(2).length > (continuous ? 1 : 0)) throw new Error("Unknown notification worker option.");
const shutdown = new AbortController();
const stop = () => shutdown.abort();
if (continuous) for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);

const { environment, deployed } = readConfig();
if (deployed && process.env.TWE_NOTIFICATION_WORKER_ENABLED !== "true") throw new Error("Hosted notification delivery requires explicit worker activation.");
const config = readNotificationConfig();
if (!config) throw new Error("Notification delivery is not configured.");
const continuationSettings = readContinuationConfig(process.env);
if (!continuationSettings) throw new Error("Enquiry continuation links are not configured.");
const continuationLinks = createContinuationLinks(continuationSettings);
const logger = createLogger("twe-notification-worker", { environment });
installProcessFailureHandlers({ logger, service: "notification_worker" });
let invitationConfig = null;
let invitationPortalOrigin = null;
try {
  invitationConfig = readInvitationDeliveryConfig(process.env);
  invitationPortalOrigin = invitationConfig ? readInvitationPortalOrigin(process.env) : null;
} catch {
  // Invalid optional invitation settings must not interrupt customer enquiry
  // acknowledgements. Never log secret contents or portal configuration values.
  invitationConfig = null;
  invitationPortalOrigin = null;
  logger.error({ eventName: "invitation.delivery_configuration_invalid" },
    "Optional staff invitation delivery disabled; review its environment configuration");
}
const pool = createDatabase(process.env, "DATABASE_URL", logger);
try {
  await verifyDatabaseIdentity(pool, { environment, organisationId: process.env.TWE_ORGANISATION_ID });
  if (deployed) await waitForHostedDatabase(
    () => verifyHostedDatabase(pool, { environment, organisationId: process.env.TWE_ORGANISATION_ID }),
    { timeoutMs: continuous ? undefined : 0, signal: shutdown.signal, onWait: () => logger.info({ eventName: "notification.worker_waiting", reason: "migration_inventory_mismatch" },
      "Waiting for this release's database migrations") });
  const templates = new EmailTemplates(pool, process.env.TWE_ORGANISATION_ID);
  const outbox = new NotificationOutbox(pool, process.env.TWE_ORGANISATION_ID, environment);
  const invitationOutbox = invitationConfig
    ? new InvitationDeliveryOutbox(pool, process.env.TWE_ORGANISATION_ID, environment) : null;
  const invitationSender = invitationConfig
    ? new InvitationEmailSender(config, invitationConfig, invitationPortalOrigin) : null;
  const reviewOutbox = new ReviewNotificationOutbox(pool, process.env.TWE_ORGANISATION_ID, config);
  const reviewSender = new ResendSender(config);
  let proposalOutbox=null;
  try {
    const linkConfig=proposalDeliveryConfig();
    if (linkConfig) proposalOutbox=createProposalOutbox(pool,process.env.TWE_ORGANISATION_ID,config,linkConfig);
  } catch { logger.warn({eventName:"proposal.configuration_invalid"},"Optional proposal delivery disabled"); }
  let packOutbox=null;
  try {
    const linkConfig=readPackDeliveryConfig();
    if (linkConfig) packOutbox=createPackOutbox(pool,process.env.TWE_ORGANISATION_ID,config,linkConfig);
  } catch { logger.warn({eventName:"travel_pack.configuration_invalid"},"Optional pack delivery disabled"); }
  let feedback=null;
  try {
    const feedbackConfig=readFeedbackConfig();
    if (feedbackConfig && feedbackConfig.environment===config.environment) {
      const capabilities=createFeedbackCapabilities(feedbackConfig);
      feedback={
        repository:new FeedbackRepository(pool,process.env.TWE_ORGANISATION_ID,environment,{capabilities}),
        outbox:new FeedbackOutbox(pool,process.env.TWE_ORGANISATION_ID,config,feedbackConfig,capabilities),
      };
    } else if (feedbackConfig) throw new Error("Feedback environment mismatch.");
  } catch { logger.warn({eventName:"feedback.configuration_invalid"},"Optional feedback delivery disabled"); }
  const questionnaireOutbox = new QuestionnaireInvitationOutbox(pool, process.env.TWE_ORGANISATION_ID, config, continuationLinks);
  const noticeOutbox = new OverpaymentNoticeOutbox(pool, process.env.TWE_ORGANISATION_ID, config);
  let nextQuestionnaireReconciliation = 0;
  let nextNoticeReconciliation = 0;
  let nextFeedbackSchedule=0;
  let nextFeedbackRetention=0;
  let nextPackReconciliation=0;
  let nextProposalReconciliation=0;
  let nextRetentionRun = 0;
  // Data retention: daily, one bounded batch. Counts only until the
  // environment sets TWE_RETENTION_ENABLED=true after staging checks.
  let nextDataRetention = 0;
  let dataRetention = null;
  try {
    const storage = readR2Config();
    dataRetention = new RetentionService(pool, process.env.TWE_ORGANISATION_ID, environment,
      { enabled: process.env.TWE_RETENTION_ENABLED === "true", store: storage ? new R2Store(storage) : null });
  } catch { logger.warn({ eventName: "retention.configuration_invalid" }, "Data retention disabled"); }
  // Automatic trip completion: counts once a day until the environment sets
  // TWE_TRIP_AUTOCOMPLETE_ENABLED=true; then it tries hourly and runs once per
  // UTC day (the run record stops restarts and a second worker repeating it).
  let nextTripAutoComplete = 0;
  let tripAutoComplete = null;
  try {
    tripAutoComplete = new TripAutoComplete(pool, process.env.TWE_ORGANISATION_ID, environment, { enabled: process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED === "true" });
  } catch { logger.warn({ eventName: "trip_autocomplete.configuration_invalid" }, "Automatic trip completion disabled"); }
  const closeoutDigestOutbox = new TripCloseoutDigestOutbox(pool, process.env.TWE_ORGANISATION_ID, config);
  let nextVerificationRetentionRun=0;
  const tick = async () => {
    if (Date.now()>=nextVerificationRetentionRun) {
      nextVerificationRetentionRun=Date.now()+60*60*1000;
      try {
        const result=await clearExpiredVerificationCodes(pool,process.env.TWE_ORGANISATION_ID,environment,{dryRun:process.env.TWE_VERIFICATION_RETENTION_ENABLED!=="true"});
        if(result.total)logger.info({eventName:"travel_plan.verification_retention",...result},"Bounded verification retention batch");
      }catch{logger.warn({eventName:"travel_plan.verification_retention_failed"},"Verification retention requires operator review");}
    }
    if (dataRetention && Date.now() >= nextDataRetention) {
      nextDataRetention = Date.now() + 24 * 60 * 60 * 1000;
      try {
        const result = await dataRetention.run();
        logger.info({ eventName: "retention.run", ...result }, result.dryRun ? "Data retention counted (no changes)" : "Data retention batch");
      } catch { logger.warn({ eventName: "retention.run_failed" }, "Data retention requires operator review"); }
    }
    if (tripAutoComplete && Date.now() >= nextTripAutoComplete) {
      nextTripAutoComplete = Date.now() + (tripAutoComplete.enabled ? 60 : 24 * 60) * 60 * 1000;
      try {
        const result = await tripAutoComplete.run();
        if (!result.skipped) logger.info({ eventName: "trip_autocomplete.run", ...result }, result.dryRun ? "Automatic trip completion counted (no changes)" : "Automatic trip completion batch");
      } catch { logger.warn({ eventName: "trip_autocomplete.run_failed" }, "Automatic trip completion requires operator review"); }
    }
    if (Date.now() >= nextRetentionRun) {
      // At most one bounded batch per day; failures cannot block email delivery.
      nextRetentionRun = Date.now() + 24 * 60 * 60 * 1000;
      try {
        const {rows} = await pool.query("SELECT twe.prune_review_notifications($1,$2,false) AS removed", [process.env.TWE_ORGANISATION_ID,environment]);
        if (rows[0]?.removed) logger.info({eventName:"review_notification.retention",removed:rows[0].removed},"Expired reconciled review queue entries removed");
      } catch {
        logger.warn({eventName:"review_notification.retention_failed"},"Review retention requires operator review");
      }
    }
    // Preserve customer acknowledgement delivery even when optional staff
    // invitation processing is unconfigured or needs a manual repair.
    const enquiryAttempted = await deliverOne(outbox, new ResendSender(config, fetch, (enquiry, client) => templates.resolveDelivery(enquiry, client), continuationLinks), logger);
    let invitationAttempted = false;
    if (invitationOutbox) {
      try {
        const invitationCopy = await templates.activeCopy("staff-invitation");
        invitationAttempted = await deliverOneInvitation(invitationOutbox, invitationSender, invitationCopy, logger);
      } catch {
        logger.warn({ eventName: "invitation.delivery_unavailable" },
          "Invitation delivery needs operator review; enquiry acknowledgements remain active");
      }
    }
    let reviewAttempted = false;
    try { reviewAttempted = await deliverOneReviewNotification(reviewOutbox, reviewSender, logger); }
    catch { logger.warn({eventName:"review_notification.unavailable"},"Review notification delivery requires operator review"); }
    let proposalAttempted=false;
    if (proposalOutbox) {
      try {
        if (Date.now()>=nextProposalReconciliation) {
          nextProposalReconciliation=Date.now()+60*60*1000;
          await proposalOutbox.expire();
        }
        proposalAttempted=await deliverOneProposal(proposalOutbox,reviewSender,logger);
      } catch { logger.warn({eventName:"proposal.delivery_unavailable"},"Proposal delivery requires operator review"); }
    }
    let packAttempted=false;
    if (packOutbox) {
      try {
        if (Date.now()>=nextPackReconciliation) {
          nextPackReconciliation=Date.now()+60*60*1000;
          await packOutbox.expire();
        }
        packAttempted=await deliverOnePack(packOutbox,reviewSender,logger);
      } catch { logger.warn({eventName:"travel_pack.delivery_unavailable"},"Travel pack delivery requires operator review"); }
    }
    let feedbackAttempted=false;
    if (feedback) {
      try {
        if (Date.now()>=nextFeedbackSchedule) {
          nextFeedbackSchedule=Date.now()+60*60*1000;
          const result=await feedback.repository.runSchedule();
          await feedback.outbox.expire();
          if (Object.values(result).some(Boolean)) logger.info({eventName:"feedback.schedule",...result},"Feedback requests scheduled");
        }
        if (Date.now()>=nextFeedbackRetention) {
          nextFeedbackRetention=Date.now()+24*60*60*1000;
          const result=await feedback.repository.retention();
          if (result.purged || result.pruned) logger.info({eventName:"feedback.retention",...result},"Feedback retention batch");
        }
        feedbackAttempted=await deliverOneFeedback(feedback.outbox,reviewSender,logger);
      } catch { logger.warn({eventName:"feedback.delivery_unavailable"},"Feedback delivery requires operator review"); }
    }
    // Questionnaires staff send from the CMS.
    let questionnaireAttempted = false;
    try {
      if (Date.now() >= nextQuestionnaireReconciliation) {
        nextQuestionnaireReconciliation = Date.now() + 60 * 60 * 1000;
        await questionnaireOutbox.expire();
      }
      questionnaireAttempted = await deliverOneQuestionnaireInvitation(questionnaireOutbox, reviewSender, logger);
    } catch { logger.warn({ eventName: "questionnaire_invitation.delivery_unavailable" }, "Questionnaire invitation delivery requires operator review"); }
    // Credit emails staff send from the payments panel.
    let noticeAttempted = false;
    try {
      if (Date.now() >= nextNoticeReconciliation) {
        nextNoticeReconciliation = Date.now() + 60 * 60 * 1000;
        await noticeOutbox.expire();
      }
      noticeAttempted = await deliverOneOverpaymentNotice(noticeOutbox, reviewSender, logger);
    } catch { logger.warn({ eventName: "overpayment_notice.delivery_unavailable" }, "Credit email delivery requires operator review"); }
    // Owner closeout summaries queued by the daily run.
    let digestAttempted = false;
    try { digestAttempted = await deliverOneTripCloseoutDigest(closeoutDigestOutbox, reviewSender, logger); }
    catch { logger.warn({ eventName: "trip_closeout_digest.delivery_unavailable" }, "Closeout summary delivery requires operator review"); }
    return invitationAttempted || enquiryAttempted || reviewAttempted || proposalAttempted || packAttempted || feedbackAttempted || questionnaireAttempted || noticeAttempted || digestAttempted;
  };
  logger.info({ eventName: "notification.worker_ready", continuous }, "Notification worker verified its environment and database.");
  if (continuous) await runNotificationLoop({ tick, signal: shutdown.signal });
  else await tick();
} catch (error) {
  // A deploy that replaces a waiting worker is an ordinary stop.
  if (!shutdown.signal.aborted) {
    logger.error({ eventName: "notification.worker_failed", ...safeErrorFields(error), ...(error instanceof ReadinessError ? { reason: error.code } : {}) }, "Notification worker needs operator review");
    process.exitCode = 1;
  }
} finally {
  for (const signal of ["SIGINT", "SIGTERM"]) process.removeListener(signal, stop);
  await pool.end();
}
