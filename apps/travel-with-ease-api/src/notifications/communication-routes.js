import {Router} from "express";
import {z} from "zod";
import {createSuccessResponse,createErrorResponse} from "@faako/api-contracts";
import {hasPermission} from "../auth/permissions.js";

const statuses=["queued","sent","delivered","delayed","bounced","failed","suppressed","complained"];
export const historyQuery=z.object({status:z.enum(statuses).optional(),type:z.enum(["enquiry","questionnaire","travel_plan","staff_access","communication"]).optional(),recordId:z.string().uuid().optional(),reference:z.string().regex(/^TP-[A-F0-9]{12}$/).optional(),search:z.string().trim().max(120).optional(),offset:z.coerce.number().int().min(0).max(10000).default(0),limit:z.coerce.number().int().min(1).max(50).default(25)}).strict();
export function communicationScope(input,actor,organisationId,environment){
  const values=[organisationId,environment], clauses=["m.organisation_id=$1","m.environment=$2"];
  const add=value=>{values.push(value);return "$"+values.length;};
  const can=permission=>hasPermission(actor,permission,organisationId);
  if(input.reference){
    if(!can("plans.read")||input.recordId||input.type) return null;
    const ref=add(input.reference);
    clauses.push("m.business_record_type='travel_plan' AND EXISTS (SELECT 1 FROM twe.travel_plans p WHERE p.organisation_id=m.organisation_id AND p.id=m.business_record_id AND p.reference="+ref+")");
  }else if(input.recordId){
    if(input.type!=="enquiry"||!can("enquiries.read"))return null;
    const id=add(input.recordId);
    clauses.push("(m.business_record_type='enquiry' AND m.business_record_id="+id+" OR m.business_record_type='questionnaire' AND EXISTS (SELECT 1 FROM twe.questionnaire_assignments q WHERE q.organisation_id=m.organisation_id AND q.id=m.business_record_id AND q.enquiry_id="+id+"))");
  }else{
    if(!can("templates.manage"))return null;
    if(input.type)clauses.push("m.business_record_type="+add(input.type));
  }
  if(input.search){
    const value=add(input.search.toLowerCase());
    clauses.push("(strpos(lower(m.recipient_email),"+value+")>0 OR strpos(lower(m.subject),"+value+")>0)");
  }
  return {clauses,values};
}
export function communicationRoutes({pool,organisationId,environment,auth}){
  const router=Router();
  router.get("/",async(req,res)=>{
    const parsed=historyQuery.safeParse(req.query);
    if(!parsed.success)return res.status(400).json(createErrorResponse({code:"validation_error",message:"Check email history filters."},{requestId:req.requestId}));
    const input=parsed.data,scope=communicationScope(input,req.staff,organisationId,environment);
    if(!scope)return res.status(403).json(createErrorResponse({code:"permission_error",message:"Email history unavailable."},{requestId:req.requestId}));
    const {clauses,values}=scope,where=clauses.join(" AND ");
    const totals=(await pool.query("SELECT m.status,count(*)::int AS count FROM twe.communication_messages m WHERE "+where+" GROUP BY m.status",values)).rows;
    const counts=Object.fromEntries(statuses.map(s=>[s,0]));
    for(const row of totals)if(Object.hasOwn(counts,row.status))counts[row.status]=row.count;
    const pageValues=[...values];
    const filter=input.status?" AND m.status=$"+pageValues.push(input.status):"";
    const limit="$"+pageValues.push(input.limit+1),offset="$"+pageValues.push(input.offset);
    const rows=(await pool.query(`SELECT m.id,m.business_record_type,m.recipient_email,m.subject,m.template_key,m.status,m.created_at,m.status_updated_at,m.last_error_code
      FROM twe.communication_messages m WHERE ${where}${filter} ORDER BY m.created_at DESC,m.id DESC LIMIT ${limit} OFFSET ${offset}`,pageValues)).rows;
    const items=rows.slice(0,input.limit);
    const events=items.length?(await pool.query(`SELECT message_id,event_type,occurred_at,code FROM (
      SELECT e.message_id,e.event_type,e.occurred_at,e.details->>'code' AS code,row_number() OVER(PARTITION BY e.message_id ORDER BY e.occurred_at DESC,e.received_at DESC,e.id DESC) AS rn
      FROM twe.communication_delivery_events e JOIN twe.communication_messages m ON m.organisation_id=e.organisation_id AND m.id=e.message_id
      WHERE e.organisation_id=$1 AND m.environment=$2 AND e.message_id=ANY($3::uuid[])
      ) ranked WHERE rn<=20 ORDER BY occurred_at DESC`,[organisationId,environment,items.map(item=>item.id)])).rows:[];
    const safeCode=value=>typeof value==="string"&&/^[a-zA-Z0-9_.-]{1,120}$/.test(value)?value:null;
    return res.json(createSuccessResponse({counts,hasMore:rows.length>input.limit,items:items.map(item=>({...item,last_error_code:safeCode(item.last_error_code),events:events.filter(e=>e.message_id===item.id).map(e=>({type:e.event_type,occurredAt:e.occurred_at,code:safeCode(e.code)}))}))},{requestId:req.requestId}));
  });
  return router;
}
