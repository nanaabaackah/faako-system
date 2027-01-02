import { Router } from "express";
import { z } from "zod";
import { createErrorResponse,createSuccessResponse } from "@faako/api-contracts";
import { TravelPlanError } from "./schema.js";
import { logRefusedLink } from "./proposal-access.js";
import { clientLimits } from "./public-limits.js";
import { requestFailureFields } from "../security/safe-error-log.js";

const token=z.string().min(80).max(128);
const linkSchema=z.object({link:token}).strict();
const codeSchema=linkSchema.extend({code:z.string().regex(/^[0-9]{6}$/)}).strict();
const viewSchema=linkSchema;
const decideSchema=viewSchema.extend({decision:z.object({
  decision:z.enum(["accepted","declined","changes_requested"]),
  selectedOptionId:z.string().uuid().nullable().default(null),
  comment:z.string().trim().max(2000).nullable().default(null),
  termsVersion:z.string().trim().min(1).max(80),
}).strict()}).strict();
// Each verified share gets a separate, host-only HttpOnly cookie. It is
// never returned in JSON or stored in browser-accessible storage.
export function proposalSessionCookieName(link) {
  const match=/^(?:v1\.([0-9a-f-]{36})\.[0-9]{10}|v2\.([0-9a-f-]{36})(?:\.[0-9]{10})?)\.[A-Za-z0-9_-]{43}$/.exec(link || "");
  return match ? "twe_proposal_" + (match[1] || match[2]) : null;
}
function readSession(req,link) {
  const name=proposalSessionCookieName(link);
  const matches=String(req.headers.cookie || "").split(";").map(item=>item.trim()).filter(item=>name && item.startsWith(name+"="));
  const proof=matches.length===1?matches[0].slice(name.length+1):"";
  if (!token.safeParse(proof).success) throw new TravelPlanError(401,"verification_required","Verify your email to open this proposal.");
  return proof;
}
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
      if (error instanceof TravelPlanError) logRefusedLink(logger,"proposal.link_refused",error,req.requestId);
      if (error instanceof TravelPlanError) return res.status(error.status).json(createErrorResponse({code:error.code,message:error.message},{requestId:req.requestId}));
      logger?.error?.({...requestFailureFields(req,error),eventName:"proposal.public_request_failed"},"Private proposal request failed");
      return res.status(503).json(createErrorResponse({code:"service_unavailable",message:"Proposal service is temporarily unavailable."},{requestId:req.requestId}));
    }
  };
  router.post("/request-code",...clientLimits(limiter,10),handle(linkSchema,(data,req)=>service.requestCode(data.link,req.requestId)));
  router.post("/verify-code",...clientLimits(limiter,30),handle(codeSchema,async(data,req)=>{
    const {proof}=await service.verifyCode(data.link,data.code,req.requestId);
    const name=proposalSessionCookieName(data.link);
    const expires=new Date(Number(proof.split(".")[2])*1000);
    if (!name || !Number.isFinite(expires.getTime())) throw new Error("Invalid verification session.");
    req.res.cookie(name,proof,{httpOnly:true,secure:!["development","test"].includes(service.environment),sameSite:"strict",path:"/api/public/proposals",expires});
    return {verified:true};
  }));
  router.post("/view",...clientLimits(limiter,60),handle(viewSchema,(data,req)=>service.view(data.link,readSession(req,data.link))));
  router.post("/decision",...clientLimits(limiter,20),handle(decideSchema,(data,req)=>service.decide(data.link,readSession(req,data.link),data.decision,req.requestId)));
  return router;
}
