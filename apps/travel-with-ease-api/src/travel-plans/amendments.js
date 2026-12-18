import { isDeepStrictEqual } from "node:util";

// Draft amendments never change the published status or the approved revision.
export function amendmentEligible(plan) {
  return Boolean(plan?.approved_revision_id&&!plan.amendment_status&&(
    plan.stage==="proposal"&&["approved","sent","viewed","accepted","declined","expired"].includes(plan.status) ||
    plan.stage==="pack"&&["approved","delivered"].includes(plan.status)
  ));
}

export function amendmentTransition(state,action,{canWrite=false,canReview=false,canApprove=false}={}) {
  const rules={
    review:{from:["draft"],allowed:canReview,state:"ready_for_review"},
    approve:{from:["draft","ready_for_review"],allowed:canApprove,state:"approved"},
    return:{from:["ready_for_review","approved"],allowed:canApprove,state:"draft"},
    publish:{from:["approved"],allowed:canApprove,state:null},
    discard:{from:["draft","ready_for_review","approved"],allowed:canApprove||(canWrite&&state==="draft"),state:null},
  };
  const rule=Object.hasOwn(rules,action)?rules[action]:null;
  if(!rule||!rule.from.includes(state))return {allowed:false,status:409,message:"The update cannot transition from its current state."};
  if(!rule.allowed)return {allowed:false,status:403,message:"You do not have permission to perform this update action."};
  return {allowed:true,state:rule.state};
}

const agreedServiceTypes = new Set(["flights","accommodation","itinerary","transportation","inclusions","budget"]);
const omitInternal = (value) => {
  if (Array.isArray(value)) return value.map(omitInternal);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !["media","mediaId","heroMediaId","clientNotes","notes","bookingReference"].includes(key))
    .map(([key,item]) => [key,omitInternal(item)]));
};

export function proposalAmendmentImpact(previous,next) {
  const before={dates:[previous.trip.startDate,previous.trip.endDate],currency:previous.trip.currency,
    services:previous.sections.filter(section=>section.visible&&agreedServiceTypes.has(section.type)).map(omitInternal)};
  const after={dates:[next.trip.startDate,next.trip.endDate],currency:next.trip.currency,
    services:next.sections.filter(section=>section.visible&&agreedServiceTypes.has(section.type)).map(omitInternal)};
  const reasons=[];
  if(!isDeepStrictEqual(before.dates,after.dates))reasons.push("dates");
  if(before.currency!==after.currency||!isDeepStrictEqual(before.services.filter(item=>item.type==="budget"),after.services.filter(item=>item.type==="budget")))reasons.push("pricing");
  if(!isDeepStrictEqual(before.services.filter(item=>item.type!=="budget"),after.services.filter(item=>item.type!=="budget")))reasons.push("services");
  return {material:reasons.length>0,reasons};
}

function preservePackDetails(proposal,pack) {
  const current=new Map(pack.sections.map(section=>[section.id,section]));
  const sections=proposal.sections.map(section=>{
    const existing=current.get(section.id);
    if(!existing||existing.type!==section.type)return section;
    const merged={...section,clientNotes:existing.clientNotes};
    if(section.type==="itinerary")merged.content={...section.content,days:section.content.days.map(day=>{
      const old=existing.content.days.find(item=>item.id===day.id);
      return old?{...day,clientNotes:old.clientNotes,media:old.media,experiences:day.experiences.map(item=>{
        const prior=old.experiences.find(entry=>entry.id===item.id);return prior?{...item,clientNotes:prior.clientNotes}:item;
      })}:day;
    })};
    if(["accommodation","dining","transportation","recommendations"].includes(section.type))merged.content={...section.content,items:section.content.items.map(item=>{
      const old=existing.content.items.find(entry=>entry.id===item.id);return old?{...item,clientNotes:old.clientNotes,media:old.media}:item;
    })};
    return merged;
  });
  for(const section of pack.sections)if(section.type==="documents"&&!sections.some(item=>item.id===section.id))sections.push(section);
  return {...proposal,packDetails:pack.packDetails,cover:{...proposal.cover,heroMediaId:pack.cover.heroMediaId},sections,
    closing:{...proposal.closing,mediaId:pack.closing.mediaId}};
}

export function mergeProposalIntoPack(proposal,pack) {
  return preservePackDetails(proposal,pack);
}
