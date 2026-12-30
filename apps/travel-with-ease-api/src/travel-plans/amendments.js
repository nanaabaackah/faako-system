import { isDeepStrictEqual } from "node:util";
import { setPlaceTimeZone, wallTime } from "@faako/validation";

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
    .filter(([key]) => !["media","mediaId","heroMediaId","clientNotes","notes","bookingReference","showBookingReference","summary","timeZone"].includes(key))
    // Confirming an airport's time zone does not change the agreed clock time.
    .map(([key,item]) => [key,key==="dateTime"?wallTime(item):omitInternal(item)]));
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

// Details staff add only while preparing the pack. A proposal update keeps them.
const packOnlyItemFields={
  flights:["clientNotes","seat","seats","cabinBaggage","holdBaggage","checkIn","policies","showBookingReference"],
  accommodation:["clientNotes","media","checkInTime","checkOutTime","inclusions","phone","email","directionsUrl","arrivalTransfer","showBookingReference"],
  dining:["clientNotes","media"],transportation:["clientNotes","media"],recommendations:["clientNotes","media"],
};
const packOnlySections=new Set(["documents","spending"]);
const keep=(item,old,fields)=>{
  const next={...item};
  for(const field of fields){if(old[field]===undefined)delete next[field];else next[field]=old[field];}
  return next;
};
// A zone confirmed in the pack survives a proposal update for the same airport.
const keepZones=(item,old)=>Object.assign({...item},...["departure","arrival"].map(side=>{
  const next=item[side],prior=old[side];
  return !next.timeZone&&prior.timeZone&&next.location===prior.location&&next.code===prior.code?{[side]:setPlaceTimeZone(next,prior.timeZone)}:{};
}));
function preservePackDetails(proposal,pack) {
  const current=new Map(pack.sections.map(section=>[section.id,section]));
  const sections=proposal.sections.map(section=>{
    const existing=current.get(section.id);
    if(!existing||existing.type!==section.type)return section;
    const merged=keep(section,existing,["clientNotes","summary"]);
    if(section.type==="itinerary")merged.content={...section.content,days:section.content.days.map(day=>{
      const old=existing.content.days.find(item=>item.id===day.id);
      return old?{...day,clientNotes:old.clientNotes,media:old.media,experiences:day.experiences.map(item=>{
        const prior=old.experiences.find(entry=>entry.id===item.id);return prior?{...item,clientNotes:prior.clientNotes}:item;
      })}:day;
    })};
    const fields=packOnlyItemFields[section.type];
    if(fields)merged.content={...section.content,items:section.content.items.map(item=>{
      const old=existing.content.items.find(entry=>entry.id===item.id);if(!old)return item;
      return keep(section.type==="flights"?keepZones(item,old):item,old,fields);
    })};
    return merged;
  });
  for(const section of pack.sections)if(packOnlySections.has(section.type)&&!sections.some(item=>item.id===section.id))sections.push(section);
  // Destinations listed only in the pack survive; the proposal's own list wins.
  const trip=proposal.trip.destinations||!pack.trip.destinations?proposal.trip:{...proposal.trip,destinations:pack.trip.destinations};
  return {...proposal,trip,packDetails:pack.packDetails,cover:{...proposal.cover,heroMediaId:pack.cover.heroMediaId},sections,
    closing:{...proposal.closing,mediaId:pack.closing.mediaId}};
}

export function mergeProposalIntoPack(proposal,pack) {
  return preservePackDetails(proposal,pack);
}
