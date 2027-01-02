import { Router } from "express";
import { z } from "zod";
import { createErrorResponse,createSuccessResponse } from "@faako/api-contracts";
import { TravelPlanError } from "./schema.js";
import { logRefusedLink } from "./proposal-access.js";
import { clientLimits } from "./public-limits.js";
import { requestFailureFields } from "../security/safe-error-log.js";
import { packTokenPattern } from "./pack-capabilities.js";
import { FeedbackError, feedbackSubmissionSchema } from "../feedback/schema.js";

const token=z.string().regex(packTokenPattern);
const linkSchema=z.object({link:token}).strict();
const codeSchema=linkSchema.extend({code:z.string().regex(/^[0-9]{6}$/)}).strict();
export function packSessionCookieName(link) {
  const match=token.safeParse(link);
  return match.success?"twe_pack_"+link.split(".")[1]:null;
}
function readSession(req,link) {
  const name=packSessionCookieName(link);
  const matches=String(req.headers.cookie||"").split(";").map(item=>item.trim()).filter(item=>name&&item.startsWith(name+"="));
  const proof=matches.length===1?matches[0].slice(name.length+1):"";
  if (!token.safeParse(proof).success) throw new TravelPlanError(401,"verification_required","Verify your email to open this travel pack.");
  return proof;
}
export function packPublicRoutes({service,allowedOrigins,limiter,logger}) {
  const router=Router();
  router.use((req,res,next)=>{
    res.set("Cache-Control","no-store");res.set("Referrer-Policy","no-referrer");
    if (!allowedOrigins.includes(req.headers.origin)||!req.is("application/json")) return res.sendStatus(403);
    next();
  });
  const handle=(schema,fn)=>async(req,res)=>{
    try {return res.json(createSuccessResponse(await fn(schema.parse(req.body),req,res),{requestId:req.requestId}));}
    catch(error){
      if(error instanceof z.ZodError)return res.status(400).json(createErrorResponse({code:"validation_error",message:"Check the submitted fields."},{requestId:req.requestId}));
      if(error instanceof TravelPlanError)logRefusedLink(logger,"travel_pack.link_refused",error,req.requestId);
      if(error instanceof TravelPlanError)return res.status(error.status).json(createErrorResponse({code:error.code,message:error.message},{requestId:req.requestId}));
      if(error instanceof FeedbackError)return res.status(error.status).json(createErrorResponse({code:error.code,message:error.message},{requestId:req.requestId}));
      logger?.error?.({...requestFailureFields(req,error),eventName:"travel_pack.public_request_failed"},"Private travel pack request failed");
      return res.status(503).json(createErrorResponse({code:"service_unavailable",message:"Travel pack temporarily unavailable."},{requestId:req.requestId}));
    }
  };
  router.post("/request-code",...clientLimits(limiter,10),handle(linkSchema,(data,req)=>service.requestCode(data.link,req.requestId)));
  router.post("/verify-code",...clientLimits(limiter,30),handle(codeSchema,async(data,req,res)=>{
    const {proof}=await service.verifyCode(data.link,data.code,req.requestId);
    const expires=new Date(Number(proof.split(".")[2])*1000);
    if(!Number.isFinite(expires.getTime()))throw new Error("Invalid verification session.");
    res.cookie(packSessionCookieName(data.link),proof,{httpOnly:true,secure:!["development","test"].includes(service.environment),sameSite:"strict",path:"/api/public/travel-packs",expires});
    return {verified:true};
  }));
  router.post("/document",...clientLimits(limiter,15),async(req,res)=>{
    try {
      const data=linkSchema.extend({entryId:z.string().uuid()}).strict().parse(req.body);
      const file=await service.download(data.link,readSession(req,data.link),data.entryId,req.requestId);
      res.set("X-Content-Type-Options","nosniff");
      res.set("Content-Security-Policy","default-src 'none'; sandbox");
      res.attachment(file.fileName);
      res.type(file.mimeType);
      return res.send(file.bytes);
    }catch(error){
      const status=error instanceof z.ZodError?400:error instanceof TravelPlanError?error.status:503;
      if(status===503)logger?.error?.({...requestFailureFields(req,error),eventName:"travel_pack.public_request_failed"},"Private travel pack request failed");
      return res.status(status).json(createErrorResponse({code:status===400?"validation_error":error instanceof TravelPlanError?error.code:"service_unavailable",message:status===401?"Verify your email to open this travel pack.":"Document unavailable."},{requestId:req.requestId}));
    }
  });
  router.post("/image",...clientLimits(limiter,180),async(req,res)=>{
    try {
      const data=linkSchema.extend({imageRef:z.string().regex(/^photo-[1-9][0-9]{0,5}$/)}).strict().parse(req.body);
      const bytes=await service.image(data.link,readSession(req,data.link),data.imageRef);
      res.set("X-Content-Type-Options","nosniff");
      res.set("Content-Security-Policy","default-src 'none'; sandbox");
      return res.type("image/webp").send(bytes);
    }catch(error){
      const status=error instanceof z.ZodError?400:error instanceof TravelPlanError?error.status:503;
      if(status===503)logger?.error?.({...requestFailureFields(req,error),eventName:"travel_pack.public_request_failed"},"Private travel pack request failed");
      return res.status(status).json(createErrorResponse({code:status===400?"validation_error":error instanceof TravelPlanError?error.code:"service_unavailable",message:status===401?"Verify your email to open this travel pack.":"Photo unavailable."},{requestId:req.requestId}));
    }
  });
  router.post("/feedback",...clientLimits(limiter,30),handle(linkSchema,(data,req)=>service.feedback(data.link,readSession(req,data.link))));
  router.post("/feedback/submit",...clientLimits(limiter,10),handle(linkSchema.extend({feedback:feedbackSubmissionSchema}).strict(),(data,req)=>service.submitFeedback(data.link,readSession(req,data.link),data.feedback,req.requestId)));
  router.post("/view",...clientLimits(limiter,60),handle(linkSchema,(data,req)=>service.view(data.link,readSession(req,data.link))));
  return router;
}
