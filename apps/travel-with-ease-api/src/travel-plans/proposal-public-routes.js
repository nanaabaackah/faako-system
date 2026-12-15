import { Router } from "express";
import { z } from "zod";
import { createErrorResponse,createSuccessResponse } from "@faako/api-contracts";
import { TravelPlanError } from "./schema.js";

const token=z.string().min(80).max(128);
const linkSchema=z.object({link:token}).strict();
const codeSchema=linkSchema.extend({code:z.string().regex(/^[0-9]{8}$/)}).strict();
const viewSchema=linkSchema.extend({proof:token}).strict();
const decideSchema=viewSchema.extend({decision:z.object({
  decision:z.enum(["accepted","declined","changes_requested"]),
  selectedOptionId:z.string().uuid().nullable().default(null),
  comment:z.string().trim().max(2000).nullable().default(null),
  termsVersion:z.string().trim().min(1).max(80),
}).strict()}).strict();
export function proposalPublicRoutes({service,allowedOrigins,limiter,logger}) {
  const router=Router();
  router.use((req,res,next)=>{
    res.set("Cache-Control","no-store"); res.set("Referrer-Policy","no-referrer");
    if (!allowedOrigins.includes(req.headers.origin) || !req.is("application/json")) return res.sendStatus(403);
    next();
  });
  const handle=(schema,fn)=>async(req,res)=>{
    try { const result=await fn(schema.parse(req.body),req); return res.json(createSuccessResponse(result,{requestId:req.requestId})); }
    catch(error) {
      if (error instanceof z.ZodError) return res.status(400).json(createErrorResponse({code:"validation_error",message:"Check the submitted fields."},{requestId:req.requestId}));
      if (error instanceof TravelPlanError) return res.status(error.status).json(createErrorResponse({code:error.code,message:error.message},{requestId:req.requestId}));
      logger?.error?.({eventName:"proposal.public_request_failed",requestId:req.requestId},"Private proposal request failed");
      return res.status(503).json(createErrorResponse({code:"service_unavailable",message:"Proposal service is temporarily unavailable."},{requestId:req.requestId}));
    }
  };
  router.post("/request-code",limiter({limit:10,windowMs:10*60000}),handle(linkSchema,(data,req)=>service.requestCode(data.link,req.requestId)));
  router.post("/verify-code",limiter({limit:30,windowMs:10*60000}),handle(codeSchema,(data,req)=>service.verifyCode(data.link,data.code,req.requestId)));
  router.post("/view",limiter({limit:60,windowMs:10*60000}),handle(viewSchema,data=>service.view(data.link,data.proof)));
  router.post("/decision",limiter({limit:20,windowMs:10*60000}),handle(decideSchema,(data,req)=>service.decide(data.link,data.proof,data.decision,req.requestId)));
  return router;
}
