import { useEffect, useRef, useState } from "react";
import { Button, TextField, TextareaField, Radio, Checkbox, IconsaxIcon, AnimatedLoadingState, ToastProvider, TWETravelDocument, TWETravelDocumentSection, useToast } from "@faako/ui";
import { proposalLinkFromHash, normalizeVerificationCode, proposalMoney, proposalDate, proposalRequest, packAccessUntil, fetchPackDocument } from "../lib/proposal-client.js";
import "@faako/ui/twe-feedback.css";
import PackFlightTicket from "./PackFlightTicket.jsx";
import PackPhotos from "./PackPhotos.jsx";

const API=import.meta.env.DEV?"":import.meta.env.PUBLIC_API_BASE_URL || "";
const decisionLabels={accepted:"Accepted",declined:"Declined",changes_requested:"Changes requested"};
const responseActionLabels={accepted:"Accept proposal",declined:"Decline proposal",changes_requested:"Send change request"};
const responseConfirmationLabels={accepted:"I have read the proposal terms and accept this proposal.",declined:"I have read the proposal terms and confirm that I want to decline this proposal.",changes_requested:"I have read the proposal terms and want Travel With Ease to review my requested changes."};
const basisLabels={per_person:"Per person",per_group:"Per group",per_room:"Per room"};
const dateTime=value=>new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(new Date(value))+" UTC";
const updatedDate=value=>value?new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"Africa/Accra"}).format(new Date(value)):"";
function Lines({items}) {
  return items?.length ? <ul>{items.map((item,index)=><li key={index}>{item}</li>)}</ul>:null;
}
function PackNote({value}) {return value?<p className="private-pack__note">{value}</p>:null;}
function TextItems({items,isPack=false,link}) {
  return <div className="private-proposal__items">{items.map((item,index)=><article key={index}>{isPack&&item.time&&<p className="private-pack__time">{item.time}</p>}<h3>{item.heading}</h3>{item.text&&<p>{item.text}</p>}{isPack&&<>{(item.pickup||item.estimatedCost)&&<dl className="private-pack__activity-facts">{item.pickup&&<div><dt>Pickup</dt><dd>{item.pickup}</dd></div>}{item.estimatedCost&&<div><dt>Estimated cost</dt><dd>{item.estimatedCost}</dd></div>}</dl>}<PackPhotos api={API} link={link} photos={item.photos}/><PackNote value={item.clientNotes}/></>}</article>)}</div>;
}
function PackChecklist({groups}){
  const [checked,setChecked]=useState({});
  return <div className="private-pack__checklist">{groups.filter(group=>group.items.length).map((group,i)=><section key={i}><h3>{group.title}</h3>{group.items.map((item,j)=>{
    const key=i+":"+j;
    return <Checkbox key={key} label={item.label+(item.required?" (required)":"")} checked={Boolean(checked[key])} onChange={event=>setChecked(current=>({...current,[key]:event.target.checked}))}/>;
  })}</section>)}</div>;
}
function ProposalSection({section,isPack=false,link}) {
  const c=section.content;
  let content;
  switch(section.type) {
    case "overview": content=<><p>{c.summary}</p><Lines items={c.highlights}/></>;break;
    case "itinerary": content=<div className="private-proposal__timeline">{c.days.map(day=><article key={day.day}><p className="private-proposal__eyebrow">Day {day.day} · {proposalDate(day.date)}</p><h3>{day.title}</h3>{day.summary&&<p>{day.summary}</p>}{isPack&&<PackPhotos api={API} link={link} photos={day.photos}/>}<TextItems items={day.experiences} isPack={isPack} link={link}/>{isPack&&<PackNote value={day.clientNotes}/>}</article>)}</div>;break;
    case "flights": content=isPack?<div className="private-pack__flight-grid">{c.items.map((flight,i)=><div key={i} className="private-pack__flight-entry"><PackFlightTicket flight={flight}/><PackNote value={flight.clientNotes}/></div>)}</div>:<div className="private-proposal__items">{c.items.map((item,i)=><article key={i}><h3>{item.carrier} {item.flightNumber}</h3><p>{item.departure.location} — {item.arrival.location}</p><p>Departure: {dateTime(item.departure.dateTime)}<br/>Arrival: {dateTime(item.arrival.dateTime)}</p>{item.cabin&&<p>{item.cabin}</p>}</article>)}</div>;break;
    case "accommodation": content=<div className="private-proposal__items">{c.items.map((item,i)=><article key={i}><h3>{item.name}</h3>{isPack&&<PackPhotos api={API} link={link} photos={item.photos}/>}<p>{item.location}</p><p>{proposalDate(item.checkIn)} — {proposalDate(item.checkOut)}</p>{item.room&&<p>{item.room}</p>}{isPack&&<PackNote value={item.clientNotes}/>}</article>)}</div>;break;
    case "budget": content=<><p>{basisLabels[c.basis]}</p><div className="private-proposal__options">{c.options.map(option=><article key={option.id}><h3>{option.name}</h3>{option.recommended&&<p className="private-proposal__eyebrow">Recommended</p>}{option.description&&<p>{option.description}</p>}<p className="private-proposal__total">{proposalMoney(option.totalMinor,c.currency)}</p><dl>{option.lines.map((line,i)=><div key={i}><dt>{line.label} × {line.quantity}</dt><dd>{proposalMoney(line.amountMinor*line.quantity,c.currency)}</dd></div>)}</dl></article>)}</div></>;break;
    case "dining":case "transportation":case "recommendations":content=<TextItems items={c.items} isPack={isPack} link={link}/>;break;
    case "inclusions":content=<div className="private-proposal__options"><article><h3>Included</h3><Lines items={c.included}/></article><article><h3>Not included</h3><Lines items={c.excluded}/></article></div>;break;
    case "requirements":case "packing":content=isPack?<PackChecklist groups={c.groups}/>:<div className="private-proposal__items">{c.groups.map((group,i)=><article key={i}><h3>{group.title}</h3><Lines items={group.items.map(item=>item.label+(item.required?" (required)":""))}/></article>)}</div>;break;
    case "safety":content=<><dl>{c.emergency.map(item=><div key={item.id}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl><Lines items={c.guidance}/></>;break;
    default:return null;
  }
  return <TWETravelDocumentSection id={"section-"+section.id} tabIndex={isPack?-1:undefined} className="private-proposal__section" layout={section.layout || "editorial"} title={section.title}>{content}{isPack&&<PackNote value={section.clientNotes}/>}</TWETravelDocumentSection>;
}
function PackCover({pack,preparedFor,link}) {
  const trip=pack.trip;
  const nights=(Date.parse(trip.endDate+"T00:00:00Z")-Date.parse(trip.startDate+"T00:00:00Z"))/86400000;
  return <section className="private-pack__cover" data-layout={pack.cover.layout || "editorial"}>
    {pack.cover.photo?<PackPhotos api={API} link={link} photos={[pack.cover.photo]} priority/>:<div className="private-pack__cover-band"/>}
    <div className="private-pack__cover-inner">
      <h1>{pack.cover.headline}</h1>
      {preparedFor&&<div className="private-pack__prepared"><span>Prepared for</span><strong>{preparedFor}</strong></div>}
      {pack.cover.subheading&&<p>{pack.cover.subheading}</p>}
      <dl className="private-pack__trip-facts">
        <div><dt>Destination</dt><dd>{trip.destination}</dd></div>
        <div><dt>Travel dates</dt><dd>{proposalDate(trip.startDate)} – {proposalDate(trip.endDate)}</dd></div>
        <div><dt>Trip duration</dt><dd>{nights+1} calendar {nights===0?"day":"days"}</dd></div>
      </dl>
    </div>
  </section>;
}
function PackContents({sections,details,hasClosing,hasDocuments}) {
  const entries=[
    ...(details?.welcome?[{id:"pack-welcome",title:"Welcome"}]:[]),
    ...(details?.purpose||details?.practicalInfo?[{id:"pack-essentials",title:"Your trip at a glance"}]:[]),
    ...(sections.some(s=>["flights","accommodation","transportation"].includes(s.type)?s.content.items.length:s.type==="safety"&&s.content.emergency.length)?[{id:"pack-quick",title:"Quick-access details"}]:[]),
    ...(sections.some(s=>s.type==="itinerary")?[{id:"pack-days",title:"Your days at a glance"}]:[]),
    ...sections.map(section=>({id:"section-"+section.id,title:section.title})),
    ...(details?.insurance?[{id:"pack-insurance",title:"Travel insurance"}]:[]),
    ...(hasDocuments?[{id:"pack-documents",title:"Documents"}]:[]),
    ...(hasClosing?[{id:"pack-closing",title:"Personal note"}]:[]),
  ];
  const jump=id=>{const target=document.getElementById(id);target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});};
  return <nav id="pack-contents" tabIndex={-1} className="private-pack__contents" aria-label="Travel pack contents">
    <h2>What's inside</h2>
    <div className="private-pack__contents-list">
      {entries.map((entry,index)=><button type="button" key={entry.id} onClick={()=>jump(entry.id)}><span className="private-pack__contents-number">{String(index+1).padStart(2,"0")}</span><span>{entry.title}</span><span aria-hidden="true"><IconsaxIcon name="ArrowRight4"/></span></button>)}
    </div>
  </nav>;
}
function PackAtAGlance({sections}) {
  const flights=sections.filter(s=>s.type==="flights").flatMap(s=>s.content.items);
  const hotels=sections.filter(s=>s.type==="accommodation").flatMap(s=>s.content.items);
  const days=sections.filter(s=>s.type==="itinerary").flatMap(s=>s.content.days);
  const transfers=sections.filter(s=>s.type==="transportation").flatMap(s=>s.content.items);
  const contacts=sections.filter(s=>s.type==="safety").flatMap(s=>s.content.emergency);
  return <>
    {(flights.length>0||hotels.length>0||transfers.length>0||contacts.length>0)&&<section id="pack-quick" tabIndex={-1} className="private-proposal__section private-pack__quick" aria-label="Quick-access details">
      <h2>Quick-access details</h2>
      {flights.length>0&&<div className="private-pack__quick-flights"><h3>Your flights</h3>{flights.map((flight,index)=><div key={index}><strong>{flight.departure.location} → {flight.arrival.location}</strong><p>{flight.carrier} {flight.flightNumber} · {dateTime(flight.departure.dateTime)}</p></div>)}</div>}
      {hotels.length>0&&<div className="private-pack__quick-stays"><h3>Your accommodation</h3>{hotels.map((hotel,index)=><div key={index}><strong>{hotel.name}</strong><p>{hotel.location}</p><p>{proposalDate(hotel.checkIn)} – {proposalDate(hotel.checkOut)}</p></div>)}</div>}
      {transfers.length>0&&<div className="private-pack__quick-stays"><h3>Getting around</h3>{transfers.map((item,i)=><div key={i}><strong>{item.heading}</strong></div>)}</div>}
      {contacts.length>0&&<dl>{contacts.map((item,i)=><div key={i}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
    </section>}
    {days.length>0&&<section id="pack-days" tabIndex={-1} className="private-proposal__section"><h2>Your days at a glance</h2><div className="private-pack__day-list">{days.map((day,index)=><div key={index}><div><strong>Day {day.day}</strong><small>{proposalDate(day.date)}</small></div><p>{day.title}</p></div>)}</div></section>}
  </>;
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
  const downloadDocument=entry=>run("document-"+entry.id,async signal=>{
    try {
      const {blob,fileName}=await fetchPackDocument(API,link,entry,signal);
      if(signal.aborted||!active.current)return;
      const url=URL.createObjectURL(blob),anchor=document.createElement("a");
      anchor.href=url;anchor.download=fileName;anchor.rel="noopener";
      document.body.appendChild(anchor);anchor.click();anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(error){
      if(error.status===401)throw error;
      if(!signal.aborted)errorToast(error,"document-"+entry.id);
    }
  });
  const submit=event=>{event.preventDefault();if(isPack||!terms||!data||data.decision)return;void run("decision",async signal=>{
    const receipt=await proposalRequest(API,"decision",{link,decision:{decision:choice,selectedOptionId:choice==="accepted"&&option?option:null,comment:comment.trim()||null,termsVersion:data.terms.version}},signal);
    if(!signal.aborted&&active.current){setData(current=>({...current,decision:receipt}));setComment("");pushToast({id:"proposal-decision",tone:"success",title:"Your response has been recorded"});}
  });};
  if(state==="loading")return <section className="private-proposal__access private-proposal__access--loading"><AnimatedLoadingState page variant="detail" title={isPack?"Opening your travel pack":"Opening your proposal"} message={null}/></section>;
  if(state==="unavailable")return <section className="private-proposal__access"><h1>Link unavailable</h1><p>This private link is invalid or has expired. Contact Travel With Ease for help.</p></section>;
  if(state==="retry")return <section className="private-proposal__access"><h1>Unable to open {isPack?"your travel pack":"your proposal"}</h1><Button type="button" loading={busy==="open"} onClick={()=>run("open",open)}>Try again</Button></section>;
  if(state==="verify")return <section className="private-proposal__access"><h1>Verify your email</h1><p>{requested?"Enter the six-digit code sent to your email.":"Verify once to access your "+(isPack?"travel pack.":"proposal.")}</p>
    {!requested?<Button type="button" variant="primary" loading={busy==="send"} loadingLabel="Sending…" disabled={Boolean(busy)} onClick={requestCode}>Send code</Button>:
      <form onSubmit={verify}><TextField label="Verification code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} required maxLength={6} onChange={event=>setCode(normalizeVerificationCode(event.target.value))} disabled={Boolean(busy)}/>
        <Button type="submit" variant="primary" disabled={code.length!==6||Boolean(busy)} loading={busy==="verify"} loadingLabel="Verifying…">Verify and continue</Button>
        <Button type="button" variant="secondary" disabled={cooldown>0||Boolean(busy)} loading={busy==="send"} onClick={requestCode}>{cooldown>0?"Resend code in "+cooldown+"s":"Resend code"}</Button>
      </form>}
    </section>;
  const proposal=isPack?data.pack:data.proposal;
  const accessUntil=isPack?packAccessUntil(data.expiresAt):"";
  const options=proposal.sections.filter(section=>section.type==="budget").flatMap(section=>section.content.options);
  return <TWETravelDocument as="div" className={"private-proposal__document"+(isPack?" private-pack__document":"")} kind={isPack ? "pack" : "proposal"} layout={proposal.cover.layout || "editorial"}>
    {isPack?<PackCover pack={proposal} preparedFor={data.preparedFor} link={link}/>:<section className="private-proposal__cover" data-layout={proposal.cover.layout || "editorial"}><p className="private-proposal__eyebrow">Your group proposal</p><h1>{proposal.cover.headline}</h1>{proposal.cover.subheading&&<p>{proposal.cover.subheading}</p>}<p>{proposal.trip.destination} · {proposalDate(proposal.trip.startDate)} — {proposalDate(proposal.trip.endDate)}</p></section>}
    {isPack&&<><PackContents sections={proposal.sections} details={proposal.packDetails} hasClosing={Boolean(proposal.closing)} hasDocuments={Boolean(data.documents?.length)}/>
      {proposal.packDetails?.welcome&&<TWETravelDocumentSection id="pack-welcome" tabIndex={-1} className="private-proposal__section" title={<>Welcome{data.preparedFor?", "+data.preparedFor:""}</>}><p className="private-pack__personal-note">{proposal.packDetails.welcome}</p></TWETravelDocumentSection>}
      {(proposal.packDetails?.purpose||proposal.packDetails?.practicalInfo)&&<TWETravelDocumentSection id="pack-essentials" tabIndex={-1} className="private-proposal__section" title="Your trip at a glance">{proposal.packDetails.purpose&&<p><strong>Trip purpose:</strong> {proposal.packDetails.purpose}</p>}<p>{proposal.trip.destination} · {proposalDate(proposal.trip.startDate)} – {proposalDate(proposal.trip.endDate)}</p>{proposal.packDetails.practicalInfo&&<p className="private-pack__multiline">{proposal.packDetails.practicalInfo}</p>}</TWETravelDocumentSection>}
      <PackAtAGlance sections={proposal.sections}/></>}
    {proposal.sections.map(section=><ProposalSection key={section.id} section={section} isPack={isPack} link={link}/>)}
    {isPack&&proposal.packDetails?.insurance&&<TWETravelDocumentSection id="pack-insurance" tabIndex={-1} className="private-proposal__section" title="Travel insurance"><p className="private-pack__multiline">{proposal.packDetails.insurance}</p></TWETravelDocumentSection>}
    {isPack&&Boolean(data.documents?.length)&&<TWETravelDocumentSection id="pack-documents" tabIndex={-1} className="private-proposal__section" title="Documents"><div className="private-pack__document-list">{data.documents.map(entry=><article key={entry.id}><div><strong>{entry.label}</strong>{entry.description&&<p>{entry.description}</p>}<small>{entry.mimeType==="application/pdf"?"PDF":"Image"} · {Math.max(1,Math.round(entry.byteSize/1024))} KB</small></div><Button type="button" variant="secondary" disabled={Boolean(busy)} loading={busy==="document-"+entry.id} loadingLabel="Downloading…" onClick={()=>downloadDocument(entry)}>Download</Button></article>)}</div></TWETravelDocumentSection>}
    {proposal.closing&&<section id={isPack?"pack-closing":undefined} tabIndex={isPack?-1:undefined} className={isPack?"private-pack__closing":"private-proposal__section"}><h2>{proposal.closing.heading}</h2><p className={isPack?"private-pack__personal-note":undefined}>{proposal.closing.message}</p>{isPack&&proposal.closing.photo&&<PackPhotos api={API} link={link} photos={[proposal.closing.photo]}/>}</section>}
    {isPack&&<button type="button" className="private-pack__back-contents" onClick={()=>{const target=document.getElementById("pack-contents");target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});}}>Back to contents</button>}
    {isPack&&accessUntil&&<p className="private-proposal__hint">Available through {accessUntil} (Ghana time).</p>}
    {data.updatedAt&&<p className="private-proposal__hint">Last updated {updatedDate(data.updatedAt)}.</p>}
    {!isPack&&<section className="private-proposal__section private-proposal__response"><h2>Your response</h2>
      {data.decision?<div role="status"><h3>{decisionLabels[data.decision.decision]}</h3><p>Your response has been recorded. Travel With Ease will be in touch with the next steps.</p></div>:
        <form onSubmit={submit}>
          <fieldset disabled={Boolean(busy)}><legend>Choose your response</legend>{Object.entries(decisionLabels).map(([value])=><Radio key={value} name="proposal-decision" value={value} checked={choice===value} label={{accepted:"Accept proposal",declined:"Decline proposal",changes_requested:"Request changes"}[value]} onChange={()=>setChoice(value)}/>)}</fieldset>
          {choice==="accepted"&&options.length>0&&<fieldset disabled={Boolean(busy)}><legend>Preferred pricing option (optional)</legend><Radio name="pricing-option" checked={!option} label="No preference" onChange={()=>setOption("")}/>{options.map(item=><Radio key={item.id} name="pricing-option" value={item.id} checked={option===item.id} label={item.name} onChange={()=>setOption(item.id)}/>)}</fieldset>}
          <TextareaField label={choice==="changes_requested"?"Requested changes":"Comment (optional)"} value={comment} maxLength={2000} rows={4} disabled={Boolean(busy)} onChange={event=>setComment(event.target.value)}/>
          <details className="private-proposal__terms"><summary>Read proposal terms</summary><p>{data.terms.text}</p></details>
          <Checkbox label={responseConfirmationLabels[choice]} checked={terms} disabled={Boolean(busy)} onChange={event=>setTerms(event.target.checked)}/>
          <Button type="submit" variant="primary" disabled={!terms||Boolean(busy)} loading={busy==="decision"} loadingLabel="Submitting…">{responseActionLabels[choice]}</Button>
        </form>}
    </section>}
  </TWETravelDocument>;
}
