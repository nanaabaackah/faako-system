import { useEffect, useRef, useState } from "react";
import { Button, TextField, TextareaField, Radio, Checkbox, AnimatedLoadingState, ToastProvider, TravelFeedbackForm, useToast } from "@faako/ui";
import { TravelDocumentView } from "@faako/ui/travel-document";
import { proposalLinkFromHash, normalizeVerificationCode, proposalRequest, fetchPackDocument, fetchPackPhoto } from "../lib/proposal-client.js";
import "@faako/ui/twe-feedback.css";
import PackPhotos from "./PackPhotos.jsx";

const API=import.meta.env.DEV?"":import.meta.env.PUBLIC_API_BASE_URL || "";
const decisionLabels={accepted:"Accepted",declined:"Declined",changes_requested:"Changes requested"};
const responseActionLabels={accepted:"Accept proposal",declined:"Decline proposal",changes_requested:"Send change request"};
const responseConfirmationLabels={accepted:"I have read the proposal terms and accept this proposal.",declined:"I have read the proposal terms and confirm that I want to decline this proposal.",changes_requested:"I have read the proposal terms and want Travel With Ease to review my requested changes."};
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
  const [printing,setPrinting]=useState(false);
  const [cooldown,setCooldown]=useState(0);
  const [requested,setRequested]=useState(false);
  const [choice,setChoice]=useState("accepted");
  const [option,setOption]=useState("");
  const [comment,setComment]=useState("");
  const [terms,setTerms]=useState(false);
  const [feedback,setFeedback]=useState(null);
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
  // Feedback opens inside the pack once the trip has ended. Failure to load it
  // never blocks the pack itself.
  useEffect(()=>{
    if(!isPack||state!=="ready"||!link)return undefined;
    const abort=new AbortController();
    proposalRequest(API,"feedback",{link},abort.signal,fetch,mode).then(result=>{if(!abort.signal.aborted)setFeedback(result);}).catch(()=>{});
    return()=>abort.abort();
  },[isPack,state,link,mode]);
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
  // A generated document, not a print of this page. The generator and its fonts
  // load only when a traveller asks for the file.
  const saveAsPdf=async()=>{
    if(printing)return;
    setPrinting(true);
    try{
      const {downloadTravelPackPdf}=await import("@faako/ui/travel-document/pdf");
      const styles=getComputedStyle(document.body);
      const {missingPhotos}=await downloadTravelPackPdf({document:proposal,preparedFor:data.preparedFor,documents:data.documents||[],updatedAt:data.updatedAt,
        headingFont:styles.getPropertyValue("--font-display"),bodyFont:styles.getPropertyValue("--font-body"),
        logoUrl:document.querySelector(".private-proposal__header img")?.src,isCurrent:()=>active.current,
        fetchPhoto:photo=>fetchPackPhoto(API,link,photo.ref)});
      if(missingPhotos&&active.current)pushToast({id:"pack-pdf",tone:"warning",title:"PDF saved without some photos",message:missingPhotos===1?"One photo could not be loaded.":missingPhotos+" photos could not be loaded."});
    }catch{
      if(active.current)pushToast({id:"pack-pdf",tone:"error",title:"PDF not created",message:"Check your connection and try again."});
    }finally{if(active.current)setPrinting(false);}
  };
  const options=proposal.sections.filter(section=>section.type==="budget").flatMap(section=>section.content.options);
  // The document itself is the shared renderer used by the staff preview.
  return <TravelDocumentView kind={mode} document={proposal} preparedFor={isPack?data.preparedFor:null}
    renderPhotos={(photos,display)=><PackPhotos api={API} link={link} photos={photos} priority={display?.priority}/>}
    documents={isPack?data.documents||[]:[]} expiresAt={isPack?data.expiresAt:null} updatedAt={data.updatedAt}
    feedback={isPack&&feedback?.available?<TravelFeedbackForm firstName={feedback.firstName} answer={feedback.response}
      onSubmit={async answer=>{
        try{const result=await proposalRequest(API,"feedback/submit",{link,feedback:answer},undefined,fetch,mode);if(active.current)setFeedback({...result,available:true});}
        catch(error){if(error.status===401&&active.current){setData(null);setState("verify");setRequested(false);}throw error;}
      }}/>:null}
    actions={isPack?<Button type="button" variant="secondary" loading={printing} loadingLabel="Creating PDF…" onClick={()=>void saveAsPdf()}>Save as PDF</Button>:null}
    renderDocumentAction={entry=><Button type="button" variant="secondary" disabled={Boolean(busy)} loading={busy==="document-"+entry.id} loadingLabel="Downloading…" onClick={()=>downloadDocument(entry)}>Download</Button>}>
    {!isPack&&<section className="private-proposal__section private-proposal__response"><h2>Your response</h2>
      {data.decision?<div role="status"><h3>{decisionLabels[data.decision.decision]}</h3><p>Your response has been recorded. Travel With Ease will be in touch with the next steps.</p></div>:
        <form onSubmit={submit}>
          <fieldset disabled={Boolean(busy)}><legend>Choose your response</legend>{Object.entries(decisionLabels).map(([value])=><Radio key={value} name="proposal-decision" value={value} checked={choice===value} label={{accepted:"Accept proposal",declined:"Decline proposal",changes_requested:"Request changes"}[value]} onChange={()=>setChoice(value)}/>)}</fieldset>
          {choice==="accepted"&&options.length>0&&<fieldset disabled={Boolean(busy)}><legend>Preferred pricing option (optional)</legend><Radio name="pricing-option" checked={!option} label="No preference" onChange={()=>setOption("")}/>{options.map(item=><Radio key={item.id} name="pricing-option" value={item.id} checked={option===item.id} label={item.name} onChange={()=>setOption(item.id)}/>)}</fieldset>}
          <TextareaField label={choice==="changes_requested"?"Requested changes":"Comment (optional)"} required={choice==="changes_requested"} value={comment} maxLength={2000} rows={4} disabled={Boolean(busy)} onChange={event=>setComment(event.target.value)}/>
          <details className="private-proposal__terms"><summary>Read proposal terms</summary><p>{data.terms.text}</p></details>
          <Checkbox label={responseConfirmationLabels[choice]} checked={terms} disabled={Boolean(busy)} onChange={event=>setTerms(event.target.checked)}/>
          <Button type="submit" variant="primary" disabled={!terms||Boolean(busy)} loading={busy==="decision"} loadingLabel="Submitting…">{responseActionLabels[choice]}</Button>
        </form>}
    </section>}
  </TravelDocumentView>;
}
