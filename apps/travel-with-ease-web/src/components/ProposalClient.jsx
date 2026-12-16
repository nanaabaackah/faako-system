import { useEffect, useRef, useState } from "react";
import { Button, TextField, TextareaField, Radio, Checkbox, AnimatedLoadingState, ToastProvider, useToast } from "@faako/ui";
import { proposalLinkFromHash, normalizeVerificationCode, proposalMoney, proposalDate, proposalRequest, packAccessUntil } from "../lib/proposal-client.js";
import "@faako/ui/twe-feedback.css";

const API=import.meta.env.DEV?"":import.meta.env.PUBLIC_API_BASE_URL || "";
const decisionLabels={accepted:"Accepted",declined:"Declined",changes_requested:"Changes requested"};
const basisLabels={per_person:"Per person",per_group:"Per group",per_room:"Per room"};
const dateTime=value=>new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(new Date(value))+" UTC";
function Lines({items}) {
  return items?.length ? <ul>{items.map((item,index)=><li key={index}>{item}</li>)}</ul>:null;
}
function TextItems({items}) {
  return <div className="private-proposal__items">{items.map((item,index)=><article key={index}><h3>{item.heading}</h3>{item.text&&<p>{item.text}</p>}</article>)}</div>;
}
function ProposalSection({section}) {
  const c=section.content;
  let content;
  switch(section.type) {
    case "overview": content=<><p>{c.summary}</p><Lines items={c.highlights}/></>;break;
    case "itinerary": content=<div className="private-proposal__timeline">{c.days.map(day=><article key={day.day}><p className="private-proposal__eyebrow">Day {day.day} · {proposalDate(day.date)}</p><h3>{day.title}</h3>{day.summary&&<p>{day.summary}</p>}<TextItems items={day.experiences}/></article>)}</div>;break;
    case "flights": content=<div className="private-proposal__items">{c.items.map((item,i)=><article key={i}><h3>{item.carrier} {item.flightNumber}</h3><p>{item.departure.location} — {item.arrival.location}</p><p>Departure: {dateTime(item.departure.dateTime)}<br/>Arrival: {dateTime(item.arrival.dateTime)}</p>{item.cabin&&<p>{item.cabin}</p>}</article>)}</div>;break;
    case "accommodation": content=<div className="private-proposal__items">{c.items.map((item,i)=><article key={i}><h3>{item.name}</h3><p>{item.location}</p><p>{proposalDate(item.checkIn)} — {proposalDate(item.checkOut)}</p>{item.room&&<p>{item.room}</p>}</article>)}</div>;break;
    case "budget": content=<><p>{basisLabels[c.basis]}</p><div className="private-proposal__options">{c.options.map(option=><article key={option.id}><h3>{option.name}</h3>{option.recommended&&<p className="private-proposal__eyebrow">Recommended</p>}{option.description&&<p>{option.description}</p>}<p className="private-proposal__total">{proposalMoney(option.totalMinor,c.currency)}</p><dl>{option.lines.map((line,i)=><div key={i}><dt>{line.label} × {line.quantity}</dt><dd>{proposalMoney(line.amountMinor*line.quantity,c.currency)}</dd></div>)}</dl></article>)}</div></>;break;
    case "dining":case "transportation":case "recommendations":content=<TextItems items={c.items}/>;break;
    case "inclusions":content=<div className="private-proposal__options"><article><h3>Included</h3><Lines items={c.included}/></article><article><h3>Not included</h3><Lines items={c.excluded}/></article></div>;break;
    case "requirements":case "packing":content=<div className="private-proposal__items">{c.groups.map((group,i)=><article key={i}><h3>{group.title}</h3><Lines items={group.items.map(item=>item.label+(item.required?" (required)":""))}/></article>)}</div>;break;
    case "safety":content=<><dl>{c.emergency.map(item=><div key={item.id}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl><Lines items={c.guidance}/></>;break;
    default:return null;
  }
  return <section id={"section-"+section.id} className="private-proposal__section"><h2>{section.title}</h2>{content}</section>;
}
export default function ProposalClient({mode="proposal"}){
  return <ToastProvider presentation="twe"><ProposalClientContent mode={mode}/></ToastProvider>;
}
function ProposalClientContent({mode}){
  const isPack=mode==="pack";
  const {pushToast}=useToast();
  const [state,setState]=useState("loading");
  const [link,setLink]=useState("");
  const [data,setData]=useState(null);
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState("");
  const [cooldown,setCooldown]=useState(0);
  const [requested,setRequested]=useState(false);
  const [choice,setChoice]=useState("accepted");
  const [option,setOption]=useState("");
  const [comment,setComment]=useState("");
  const [terms,setTerms]=useState(false);
  const active=useRef(false);
  const lock=useRef(false);
  const controller=useRef(null);
  const errorToast=(error,id)=>pushToast({id,tone:"error",title:"Unable to complete request",message:error.message});
  useEffect(()=>{
    active.current=true;
    const abort=new AbortController();
    // Keep the capability in the URL fragment for reload/reopen. It never
    // goes into the HTTP URL, localStorage, analytics or external links.
    const token=proposalLinkFromHash(window.location.hash,mode);
    setLink(token);
    if(!token){setState("unavailable");return()=>{active.current=false;abort.abort();};}
    proposalRequest(API,"view",{link:token},abort.signal,fetch,mode).then(result=>{
      if(!abort.signal.aborted){setData(result);setState("ready");}
    }).catch(error=>{
      if(!abort.signal.aborted)setState(error.status===401?"verify":[404,410].includes(error.status)?"unavailable":"retry");
    });
    return()=>{active.current=false;abort.abort();controller.current?.abort();};
  },[mode]);
  useEffect(()=>{
    if(!cooldown)return undefined;
    const timer=window.setTimeout(()=>setCooldown(value=>Math.max(0,value-1)),1000);
    return()=>window.clearTimeout(timer);
  },[cooldown]);
  const run=async(action,work)=>{
    if(lock.current)return;
    lock.current=true;setBusy(action);
    const abort=new AbortController();controller.current=abort;
    try{await work(abort.signal);}catch(error){
      if(!abort.signal.aborted&&active.current){
        if([404,410].includes(error.status)){setData(null);setState("unavailable");}
        else if(error.status===401){setData(null);setState("verify");setRequested(false);setCode("");}
        else errorToast(error,"proposal-"+action);
      }
    }finally{lock.current=false;if(active.current&&!abort.signal.aborted)setBusy("");}
  };
  const open=signal=>proposalRequest(API,"view",{link},signal,fetch,mode).then(result=>{if(active.current&&!signal.aborted){setData(result);setState("ready");}});
  const requestCode=()=>run("send",async signal=>{
    await proposalRequest(API,"request-code",{link},signal,fetch,mode);
    if(!signal.aborted&&active.current){setRequested(true);setCooldown(60);setCode("");}
  });
  const verify=event=>{event.preventDefault();if(code.length!==6)return;void run("verify",async signal=>{
    await proposalRequest(API,"verify-code",{link,code},signal,fetch,mode);
    if(!signal.aborted&&active.current)setCode("");
    await open(signal);
  });};
  const submit=event=>{event.preventDefault();if(isPack||!terms||!data||data.decision)return;void run("decision",async signal=>{
    const receipt=await proposalRequest(API,"decision",{link,decision:{decision:choice,selectedOptionId:choice==="accepted"&&option?option:null,comment:comment.trim()||null,termsVersion:data.terms.version}},signal);
    if(!signal.aborted&&active.current){setData(current=>({...current,decision:receipt}));setComment("");pushToast({id:"proposal-decision",tone:"success",title:"Your response has been recorded"});}
  });};
  if(state==="loading")return <section className="private-proposal__access"><AnimatedLoadingState title={isPack?"Opening your travel pack":"Opening your proposal"}/></section>;
  if(state==="unavailable")return <section className="private-proposal__access"><h1>Link unavailable</h1><p>This private link is invalid or has expired. Contact Travel With Ease for help.</p></section>;
  if(state==="retry")return <section className="private-proposal__access"><h1>Unable to open {isPack?"your travel pack":"your proposal"}</h1><p>Please try again.</p><Button type="button" loading={busy==="open"} onClick={()=>run("open",open)}>Try again</Button></section>;
  if(state==="verify")return <section className="private-proposal__access"><p className="private-proposal__eyebrow">Private access</p><h1>Verify your email</h1><p>{requested?"Enter the six-digit code sent to your email.":"Verify once to access your "+(isPack?"travel pack.":"proposal.")}</p>
    {!requested?<Button type="button" variant="primary" loading={busy==="send"} loadingLabel="Sending…" disabled={Boolean(busy)} onClick={requestCode}>Send code</Button>:
      <form onSubmit={verify}><TextField label="Verification code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} required maxLength={6} onChange={event=>setCode(normalizeVerificationCode(event.target.value))} disabled={Boolean(busy)}/>
        <Button type="submit" variant="primary" disabled={code.length!==6||Boolean(busy)} loading={busy==="verify"} loadingLabel="Verifying…">Verify and continue</Button>
        <Button type="button" variant="ghost" disabled={cooldown>0||Boolean(busy)} loading={busy==="send"} onClick={requestCode}>{cooldown>0?"Resend code in "+cooldown+"s":"Resend code"}</Button>
      </form>}
    </section>;
  const proposal=isPack?data.pack:data.proposal;
  const accessUntil=isPack?packAccessUntil(data.expiresAt):"";
  const options=proposal.sections.filter(section=>section.type==="budget").flatMap(section=>section.content.options);
  return <div className="private-proposal__document">
    <section className="private-proposal__cover"><p className="private-proposal__eyebrow">{isPack?"Your travel pack":"Your group proposal"}</p><h1>{proposal.cover.headline}</h1>{proposal.cover.subheading&&<p>{proposal.cover.subheading}</p>}<p>{proposal.trip.destination} · {proposalDate(proposal.trip.startDate)} — {proposalDate(proposal.trip.endDate)}</p></section>
    {isPack&&<nav className="private-proposal__contents" aria-label="Travel pack sections">{proposal.sections.map(section=><a key={section.id} href={"#access="+encodeURIComponent(link)} onClick={event=>{event.preventDefault();document.getElementById("section-"+section.id)?.scrollIntoView({block:"start"});}}>{section.title}</a>)}</nav>}
    {proposal.sections.map(section=><ProposalSection key={section.id} section={section}/>)}
    {proposal.closing&&<section className="private-proposal__section"><h2>{proposal.closing.heading}</h2><p>{proposal.closing.message}</p></section>}
    {isPack&&accessUntil&&<p className="private-proposal__hint">Available through {accessUntil} (Ghana time).</p>}
    {!isPack&&<section className="private-proposal__section private-proposal__response"><h2>Your response</h2>
      {data.decision?<div role="status"><h3>{decisionLabels[data.decision.decision]}</h3><p>Your response has been recorded. Travel With Ease will be in touch with the next steps.</p></div>:
        <form onSubmit={submit}>
          <fieldset disabled={Boolean(busy)}><legend>Choose your response</legend>{Object.entries(decisionLabels).map(([value])=><Radio key={value} name="proposal-decision" value={value} checked={choice===value} label={{accepted:"Accept proposal",declined:"Decline proposal",changes_requested:"Request changes"}[value]} onChange={()=>setChoice(value)}/>)}</fieldset>
          {choice==="accepted"&&options.length>0&&<fieldset disabled={Boolean(busy)}><legend>Preferred pricing option (optional)</legend><Radio name="pricing-option" checked={!option} label="No preference" onChange={()=>setOption("")}/>{options.map(item=><Radio key={item.id} name="pricing-option" value={item.id} checked={option===item.id} label={item.name} onChange={()=>setOption(item.id)}/>)}</fieldset>}
          <TextareaField label={choice==="changes_requested"?"Requested changes":"Comment (optional)"} value={comment} maxLength={2000} rows={4} disabled={Boolean(busy)} onChange={event=>setComment(event.target.value)}/>
          <details className="private-proposal__terms"><summary>Read proposal terms</summary><p>{data.terms.text}</p></details>
          <Checkbox label="I have read the proposal terms and confirm my response." checked={terms} disabled={Boolean(busy)} onChange={event=>setTerms(event.target.checked)}/>
          <Button type="submit" variant="primary" disabled={!terms||Boolean(busy)} loading={busy==="decision"} loadingLabel="Submitting…">Submit response</Button>
        </form>}
    </section>}
  </div>;
}
