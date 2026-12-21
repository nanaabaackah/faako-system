import {useEffect,useState} from "react";
import {AnimatedLoadingState,SelectField,TextField,StatusPill} from "@faako/ui";
import Button from "./ActionButton.jsx";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import "../styles/communication-history.css";

const label=value=>String(value||"").replaceAll("_"," ").replaceAll("-"," ").replace(/^./,s=>s.toUpperCase());
const format=value=>new Date(value).toLocaleString("en-GH",{timeZone:"Africa/Accra",dateStyle:"medium",timeStyle:"short"});
const statuses=["queued","sent","delivered","delayed","bounced","failed","suppressed","complained"];
const tone=value=>value==="delivered"?"success":["failed","bounced","complained"].includes(value)?"danger":"neutral";
export default function CommunicationHistory({api,reference,recordId,central=false,initialStatus=""}){
 const [status,setStatus]=useState(statuses.includes(initialStatus)?initialStatus:""),[type,setType]=useState(""),[search,setSearch]=useState(""),[query,setQuery]=useState(""),[offset,setOffset]=useState(0),[refresh,setRefresh]=useState(0);
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[expanded,setExpanded]=useState(null);
 useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setOffset(0);},300);return()=>clearTimeout(timer);},[search]);
 useEffect(()=>{
  let active=true;setLoading(true);setData(null);setError("");setExpanded(null);
  const params=new URLSearchParams({limit:"25",offset:String(offset)});
  if(reference)params.set("reference",reference);
  if(recordId){params.set("type","enquiry");params.set("recordId",recordId);}
  if(central&&type)params.set("type",type);
  if(status)params.set("status",status);
  if(query)params.set("search",query);
  api.get("/api/agent/communications?"+params,{responseMode:"data"}).then(result=>{if(active)setData(result);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[api,reference,recordId,central,type,status,query,offset,refresh]);
 const content=<>
  <header>{central&&<h3>Email history</h3>}<Button type="button" icon="refresh" variant="ghost" disabled={loading} onClick={()=>setRefresh(v=>v+1)}>Refresh</Button></header>
  {central&&data&&<div className="twe-email-history__counts">{[["Pending",data.counts.queued+data.counts.delayed],["Sent",data.counts.sent],["Delivered",data.counts.delivered],["Failed",data.counts.failed+data.counts.bounced+data.counts.complained+data.counts.suppressed]].map(([name,count])=><div key={name}><small>{name}</small><strong>{count}</strong></div>)}</div>}
  <div className="twe-email-history__filters">
   {central&&<TextField label="Search emails" value={search} maxLength={120} onChange={e=>setSearch(e.target.value)}/>}
   {central&&<SelectField label="Record type" value={type} onChange={e=>{setType(e.target.value);setOffset(0);}}><option value="">All types</option>{["enquiry","questionnaire","travel_plan","staff_access","communication"].map(value=><option key={value} value={value}>{label(value)}</option>)}</SelectField>}
   <SelectField label="Status" value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}><option value="">All statuses</option>{statuses.map(value=><option key={value} value={value}>{label(value)}</option>)}</SelectField>
  </div>
  {loading?<AnimatedLoadingState compact title="Loading emails"/>:error?<p role="alert">{error}</p>:data?.items.length===0?<p>No recorded emails.</p>:data&&<div className="twe-email-history__list">{data.items.map(item=><article key={item.id}>
   <button type="button" className="twe-email-history__row" aria-expanded={expanded===item.id} onClick={()=>setExpanded(current=>current===item.id?null:item.id)}><span><strong>{item.subject}</strong><small>{item.recipient_email} · {label(item.template_key)}</small></span><span><StatusPill tone={tone(item.status)}>{label(item.status)}</StatusPill><small>{format(item.created_at)}</small></span></button>
   {expanded===item.id&&<div className="twe-email-history__detail">{item.last_error_code&&<p>Reason: {label(item.last_error_code)}</p>}{item.events.length?<ol>{item.events.map((event,index)=><li key={index}><strong>{label(event.type)}</strong> <time dateTime={event.occurredAt}>{format(event.occurredAt)}</time>{event.code&&<small>{label(event.code)}</small>}</li>)}</ol>:<p>No provider events recorded.</p>}{item.business_record_type==="travel_plan"&&<small>Manage link delivery in the travel plan.</small>}</div>}
  </article>)}</div>}
  <div className="twe-email-history__pagination"><Button type="button" variant="secondary" disabled={loading||offset===0} onClick={()=>setOffset(v=>Math.max(0,v-25))}>Previous</Button><Button type="button" variant="secondary" disabled={loading||!data?.hasMore} onClick={()=>setOffset(v=>v+25)}>Next</Button></div>
 </>;
 // The central page is the history itself; on a record it stays out of the way until opened.
 if(central)return <section className="workspace-panel twe-email-history" aria-label="Email history">{content}</section>;
 const count=data?.counts?Object.values(data.counts).reduce((total,value)=>total+value,0):null;
 return <HistoryDisclosure title="Message history" count={count}><div className="twe-email-history">{content}</div></HistoryDisclosure>;
}
