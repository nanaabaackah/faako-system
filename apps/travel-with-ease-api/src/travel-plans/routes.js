import { Router, raw } from "express";
import { BookingAttachments,maxBookingUploadBytes } from "./booking-attachments.js";
import { TravelPlanPayments } from "./payments.js";
import { TravelPackDelivery } from "./pack-delivery.js";
import { TravelPlanAmendmentPublication } from "./amendment-publication.js";
import { readPackDeliveryConfig } from "./pack-outbox.js";
import { ProposalParticipants } from "./participants.js";
import { clientPreview } from "./client-preview.js";
import { TripCloseout } from "./closeout.js";
import { TRIP_LIFECYCLES } from "./lifecycle.js";
import { auditProposalRefusal } from "./trip-type.js";
import { ProposalDelivery, proposalDeliveryConfig, proposalDeliveryAvailable } from "./proposal-delivery.js";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import {
  createTravelPlanSchema, saveTravelPlanSchema, transitionTravelPlanSchema,
  TravelPlanError, travelPlanReferenceSchema, travelPlanStageSchema, travelPlanStatusSchema,
} from "./schema.js";

const listSchema = z.object({
  stage: travelPlanStageSchema.optional(),
  status: z.union([travelPlanStatusSchema, z.literal("changes_requested")]).optional(),
  lifecycle: z.enum(TRIP_LIFECYCLES).optional(),
  overdue: z.enum(["true", "false"]).optional().transform(value => value === "true"),
  // Confirmed trips only: approved or delivered packs and accepted proposals without one.
  trips: z.enum(["true", "false"]).optional().transform(value => value === "true"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

export function travelPlanRoutes({ repository, auth, notices = null, limiter = null }) {
  const router = Router();
  const payments = new TravelPlanPayments(repository.pool, repository.organisationId);
  const participants = new ProposalParticipants(repository.pool, repository.organisationId);
  // Intentionally no inspection verifier or write store until hosted Gateway acceptance.
  const attachments=new BookingAttachments(repository);
  const closeout=()=>new TripCloseout(repository.pool,repository.organisationId,process.env.APP_ENV||"development");
  const send = (req, res, data, status = 200) => res.status(status).json(createSuccessResponse(data, { requestId: req.requestId }));
  const found = (value) => { if (!value) throw new TravelPlanError(404, "not_found", "Travel plan not found."); return value; };
  router.use(auth.requirePermission("plans.read"));

  router.get("/", async (req, res) => send(req, res, { items: await repository.list(listSchema.parse(req.query)) }));
  router.post("/", auth.requireMutation, auth.requirePermission("plans.write"), async (req, res) => {
    const input = createTravelPlanSchema.parse(req.body);
    send(req, res, await repository.create(input, req.staff, req.requestId), 201);
  });
  router.get("/summary", async (req, res) => send(req, res, await repository.summary()));
  router.get("/attention", async (req, res) => send(req, res, await repository.attention()));
  // Automatic completion writes only where the environment enables it; the Owner sets the days.
  const autoCompletion=()=>process.env.TWE_TRIP_AUTOCOMPLETE_ENABLED==="true";
  router.get("/closeout-settings", async (req, res) => send(req, res, await closeout().settings(autoCompletion())));
  router.post("/closeout-settings", auth.requireMutation, auth.requirePermission("plans.approve"), async (req, res) =>
    send(req, res, await closeout().updateSettings(req.body, req.staff, req.requestId, autoCompletion())));
  router.get("/:reference", async (req, res) => send(req, res, found(await repository.get(travelPlanReferenceSchema.parse(req.params.reference)))));
  router.get("/:reference/revisions", async (req, res) => send(req, res, { items: await repository.history(travelPlanReferenceSchema.parse(req.params.reference)) }));
  router.get("/:reference/closeout", async (req,res) => send(req,res,{...await closeout().checklist(travelPlanReferenceSchema.parse(req.params.reference),req.staff),automaticCompletion:autoCompletion()}));
  // Owner or Superadmin only; each is keyed, versioned, audited and recorded as a closeout event.
  for (const action of ["complete","reopen","cancel","restore"]) {
    router.post(`/:reference/${action}`,auth.requireMutation,auth.requirePermission("plans.approve"),async(req,res)=>{
      const result=await closeout()[action](travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId);
      send(req,res,result,result.replayed?200:201);
    });
  }
  router.get("/:reference/participants", async (req,res) => {
    send(req,res,{...await participants.get(travelPlanReferenceSchema.parse(req.params.reference)),deliveryEnabled:proposalDeliveryAvailable()});
  });
  router.post("/:reference/participants",auth.requireMutation,auth.requirePermission("plans.approve"),async (req,res) => {
    send(req,res,{...await participants.lockRoster(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId),deliveryEnabled:proposalDeliveryAvailable()});
  });
  router.post("/:reference/send-proposal",auth.requireMutation,auth.requirePermission("plans.deliver"),async (req,res) => {
    const {expectedVersion}=transitionTravelPlanSchema.parse(req.body);
    let config=null;
    try { config=proposalDeliveryConfig(); } catch { /* Fail closed without revealing configuration. */ }
    const delivery=new ProposalDelivery(repository.pool,repository.organisationId,config);
    send(req,res,await delivery.queue(travelPlanReferenceSchema.parse(req.params.reference),expectedVersion,req.staff,req.requestId),202);
  });
  router.post("/:reference/proposal-link",auth.requireMutation,auth.requirePermission("plans.deliver"),async(req,res)=>{
    const input=z.object({expectedVersion:z.number().int().min(1).max(2147483646),participantId:z.string().uuid(),shareId:z.string().uuid(),messageId:z.string().uuid(),action:z.enum(["resend","regenerate","revoke"])}).strict().parse(req.body);
    let config=null;
    try { config=proposalDeliveryConfig(); } catch { /* Revocation remains available even when delivery is disabled. */ }
    const delivery=new ProposalDelivery(repository.pool,repository.organisationId,config);
    send(req,res,await delivery.manage(travelPlanReferenceSchema.parse(req.params.reference),input,req.staff,req.requestId));
  });
  const packService=()=>{
    let config=null;
    try{config=readPackDeliveryConfig();}catch{/* Fail closed. */}
    return new TravelPackDelivery(repository.pool,repository.organisationId,process.env.APP_ENV||"development",{enabled:Boolean(config)});
  };
  router.get("/:reference/pack-delivery",async(req,res)=>{
    send(req,res,await packService().get(travelPlanReferenceSchema.parse(req.params.reference)));
  });
  router.post("/:reference/pack-delivery",auth.requireMutation,auth.requirePermission("plans.deliver"),async(req,res)=>{
    send(req,res,await packService().queue(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId),202);
  });
  router.post("/:reference/pack-link",auth.requireMutation,auth.requirePermission("plans.deliver"),async(req,res)=>{
    send(req,res,await packService().manage(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId));
  });
  router.get("/:reference/booking-attachments",async(req,res)=>send(req,res,await attachments.list(travelPlanReferenceSchema.parse(req.params.reference))));
  router.post("/:reference/booking-attachments",auth.requireMutation,auth.requirePermission("plans.documents.write"),
    (req,res,next)=>attachments.uploadEnabled?next():next(new TravelPlanError(503,"service_unavailable","Secure booking uploads are not available.")),
    raw({type:["application/pdf","image/jpeg","image/png"],limit:maxBookingUploadBytes,inflate:false}),async(req,res)=>{
      let label="";try{label=decodeURIComponent(req.get("x-booking-label")||"");}catch{/* invalid metadata */}
      send(req,res,await attachments.upload(travelPlanReferenceSchema.parse(req.params.reference),{kind:req.get("x-booking-kind"),label,confirmed:req.get("x-booking-confirmed")==="true",mimeType:req.get("content-type")},req.body,req.staff,req.requestId,req),201);
    });
  router.get("/:reference/payments", async (req,res) => {
    const pagination=z.object({limit:z.coerce.number().int().min(1).max(100).default(50),offset:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
    send(req,res,await payments.get(travelPlanReferenceSchema.parse(req.params.reference),pagination));
  });
  router.post("/:reference/payment-terms",auth.requireMutation,auth.requirePermission("plans.approve"),async (req,res)=>{
    send(req,res,await payments.setTerms(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId));
  });
  router.post("/:reference/payments",auth.requireMutation,auth.requirePermission("plans.approve"),async (req,res)=>{
    send(req,res,await payments.record(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId));
  });
  router.post("/:reference/payment-reversals",auth.requireMutation,auth.requirePermission("plans.approve"),async (req,res)=>{
    send(req,res,await payments.record(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId,"reversal"));
  });
  router.post("/:reference/payment-refunds",auth.requireMutation,auth.requirePermission("plans.approve"),async (req,res)=>{
    send(req,res,await payments.record(travelPlanReferenceSchema.parse(req.params.reference),req.body,req.staff,req.requestId,"refund"));
  });
  // Staff email the client about unresolved credit. Never automatic.
  if (notices && limiter) {
    router.get("/:reference/overpayment-notices", async (req,res) => send(req,res,await notices.list(travelPlanReferenceSchema.parse(req.params.reference),req.staff)));
    // Emails a client, so it is limited per staff member as well as per pack.
    router.post("/:reference/overpayment-notices",auth.requireMutation,auth.requirePermission("plans.approve"),
      limiter({ limit: 20, windowMs: 10 * 60_000, key: req => req.staff?.id || req.ip || "unknown" }),async (req,res)=>{
        const { idempotencyKey } = z.object({ idempotencyKey: z.string().uuid() }).strict().parse(req.body);
        const result = await notices.send(travelPlanReferenceSchema.parse(req.params.reference),idempotencyKey,req.staff,req.requestId);
        send(req,res,result.notice,result.replayed?200:201);
      });
  }
  router.post("/:reference/start-update", auth.requireMutation, auth.requirePermission("plans.write"), async (req,res)=>{
    const {expectedVersion}=transitionTravelPlanSchema.parse(req.body);
    send(req,res,await repository.startAmendment(travelPlanReferenceSchema.parse(req.params.reference),expectedVersion,req.staff,req.requestId));
  });
  router.post("/:reference/start-proposal-update",auth.requireMutation,auth.requirePermission("plans.write"),async(req,res)=>{
    const {expectedVersion}=transitionTravelPlanSchema.parse(req.body);
    send(req,res,await repository.startProposalAfterPack(travelPlanReferenceSchema.parse(req.params.reference),expectedVersion,req.staff,req.requestId),201);
  });
  router.post("/:reference/update/:action", auth.requireMutation, async (req,res)=>{
    const action=z.enum(["review","approve","return","publish","discard"]).parse(req.params.action);
    const {expectedVersion}=transitionTravelPlanSchema.parse(req.body);
    if(action!=="publish")return send(req,res,await repository.changeAmendment(travelPlanReferenceSchema.parse(req.params.reference),expectedVersion,action,req.staff,req.requestId));
    let proposalConfig=null,packConfig=null;
    try{proposalConfig=proposalDeliveryConfig();}catch{/* Publication fails closed when recipients need notification. */}
    try{packConfig=readPackDeliveryConfig();}catch{/* Publication fails closed when recipients need notification. */}
    const publisher=new TravelPlanAmendmentPublication(repository,{
      proposalDelivery:proposalConfig?new ProposalDelivery(repository.pool,repository.organisationId,proposalConfig):null,
      packDelivery:packConfig?new TravelPackDelivery(repository.pool,repository.organisationId,process.env.APP_ENV||"development",{enabled:true}):null,
    });
    send(req,res,await publisher.publish(travelPlanReferenceSchema.parse(req.params.reference),expectedVersion,req.staff,req.requestId));
  });
  // POST only so the unsaved working body can be sent; it changes nothing.
  router.post("/:reference/client-preview", auth.requireMutation, async (req, res) => {
    const { body } = z.object({ body: z.unknown() }).strict().parse(req.body);
    const plan = found(await repository.get(travelPlanReferenceSchema.parse(req.params.reference)));
    send(req, res, clientPreview(plan.stage, body));
  });
  router.post("/:reference/draft", auth.requireMutation, auth.requirePermission("plans.write"), async (req, res) => {
    const { body, expectedVersion } = saveTravelPlanSchema.parse(req.body);
    send(req, res, await repository.save(travelPlanReferenceSchema.parse(req.params.reference), body, expectedVersion, req.staff, req.requestId));
  });
  router.post("/:reference/submit-review", auth.requireMutation, auth.requirePermission("plans.review.submit"), async (req, res) => {
    const { expectedVersion } = transitionTravelPlanSchema.parse(req.body);
    send(req, res, await repository.submitForReview(travelPlanReferenceSchema.parse(req.params.reference), expectedVersion, req.staff, req.requestId));
  });
  router.post("/:reference/approve", auth.requireMutation, auth.requirePermission("plans.approve"), async (req, res) => {
    const { expectedVersion } = transitionTravelPlanSchema.parse(req.body);
    send(req, res, await repository.approve(travelPlanReferenceSchema.parse(req.params.reference), expectedVersion, req.staff, req.requestId));
  });
  router.post("/:reference/return-draft", auth.requireMutation, auth.requirePermission("plans.approve"), async (req, res) => {
    const { expectedVersion } = transitionTravelPlanSchema.parse(req.body);
    send(req, res, await repository.returnToDraft(travelPlanReferenceSchema.parse(req.params.reference), expectedVersion, req.staff, req.requestId));
  });
  router.post("/:reference/group-trip", auth.requireMutation, auth.requirePermission("plans.write"), async (req, res) => {
    const { groupTrip } = z.object({ groupTrip: z.boolean() }).strict().parse(req.body);
    send(req, res, await repository.setGroupTrip(travelPlanReferenceSchema.parse(req.params.reference), groupTrip, req.staff, req.requestId));
  });
  router.post("/:reference/turn-into-travel-plan", auth.requireMutation, auth.requirePermission("plans.write"), async (req, res) => {
    const { expectedVersion } = transitionTravelPlanSchema.parse(req.body);
    send(req, res, await repository.turnIntoTravelPlan(travelPlanReferenceSchema.parse(req.params.reference), expectedVersion, req.staff, req.requestId));
  });
  router.get("/:reference/conversion", async (req, res) => send(req, res, await repository.conversion(travelPlanReferenceSchema.parse(req.params.reference))));
  router.post("/:reference/convert", auth.requireMutation, auth.requirePermission("plans.approve"), async (req, res) => {
    const { expectedVersion } = transitionTravelPlanSchema.parse(req.body);
    send(req, res, await repository.convertAcceptedProposal(travelPlanReferenceSchema.parse(req.params.reference), expectedVersion, req.staff, req.requestId));
  });

  router.use(async (error, req, res, next) => {
    if (!(error instanceof z.ZodError) && !(error instanceof TravelPlanError)) return next(error);
    try {
      await auditProposalRefusal(repository.pool, error, { organisationId: repository.organisationId, actor: req.staff, requestId: req.requestId });
    } catch (auditError) {
      return next(auditError);
    }
    return res.status(error.status || 400).json(createErrorResponse({
      code: error.code || "validation_error",
      message: error instanceof z.ZodError ? "Check the travel plan fields." : error.message,
      ...(error instanceof z.ZodError ? { issues: error.issues.map((issue) => ({ field: issue.path.join("."), code: issue.code, message: issue.message })) } : {}),
    }, { requestId: req.requestId }));
  });
  return router;
}
