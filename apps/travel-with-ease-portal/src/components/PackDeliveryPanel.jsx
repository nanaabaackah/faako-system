import {useCallback,useEffect,useRef,useState} from "react";
import {AnimatedLoadingState,Checkbox,ERPConfirmDialog,TextField,useToast} from "@faako/ui";
import Button from "./ActionButton.jsx";
const date=value=>new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(new Date(value).getTime()-1000));
export default function PackDeliveryPanel({api,session,record,disabled,onBusyChange,onPrimaryActionChange}){
  const {pushToast}=useToast();
  const [data,setData]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
  const [name,setName]=useState(""),[email,setEmail]=useState(""),[confirmation,setConfirmation]=useState(null),[operation,setOperation]=useState(null);
  const [assignments,setAssignments]=useState({});
  const busy=Boolean(operation);
  const pending=(action,shareId)=>operation?.action===action&&operation?.shareId===shareId;
  const lock=useRef(false);
  const base="/api/agent/travel-plans/"+record.reference;
  const canDeliver=session.user.permissions.includes("plans.deliver");
  useEffect(()=>{
    let active=true;setLoading(true);
    api.get(base+"/pack-delivery",{responseMode:"data"}).then(result=>{if(active){setData(result);setError("");}}).catch(e=>{if(active){setData(null);setError(e.message);}}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[api,base,record.version,record.status,refresh]);
  useEffect(()=>{onBusyChange(busy||Boolean(confirmation));return()=>onBusyChange(false);},[busy,confirmation,onBusyChange]);
  const documents=data?.documents||[];
  const selectedEmails=id=>assignments[id]||[];
  const recipientOptions=data?.group?data.recipients:[{name:name.trim(),email:email.trim().toLowerCase()}];
  const assigned=documents.every(doc=>selectedEmails(doc.documentId).length>0&&selectedEmails(doc.documentId).every(value=>recipientOptions.some(item=>item.email===value)));
  const showPrimaryAction=Boolean(canDeliver&&data&&data.shares.length===0&&data.status==="approved"&&data.deliveryEnabled&&data.fullyPaid);
  const primaryActionDisabled=Boolean(disabled||busy||!assigned||(data?.group&&recipientOptions.length===0)||(!data?.group&&(!name.trim()||!email.includes("@"))));
  const sendPending=pending("send");
  const requestSend=useCallback(()=>setConfirmation({action:"send"}),[]);
  useEffect(()=>{
    onPrimaryActionChange?.(showPrimaryAction?{activate:requestSend,disabled:primaryActionDisabled,pending:sendPending}:null);
    return()=>onPrimaryActionChange?.(null);
  },[onPrimaryActionChange,primaryActionDisabled,requestSend,sendPending,showPrimaryAction]);
  const selectRecipient=(id,value,checked)=>setAssignments(current=>({...current,[id]:checked?[...new Set([...(current[id]||[]),value])]:(current[id]||[]).filter(email=>email!==value)}));
  const mutate=async()=>{
    if(!confirmation||lock.current||disabled||!canDeliver)return;
    const {action,share}=confirmation;lock.current=true;setOperation({action,shareId:share?.id});setConfirmation(null);
    try{
      const body=action==="send"?{expectedVersion:data.version,documentAssignments:documents.map(doc=>({documentId:doc.documentId,recipientEmails:selectedEmails(doc.documentId)})),...(!data.group?{recipient:{name:name.trim(),email:email.trim()}}:{})}:{expectedVersion:data.version,shareId:share.id,messageId:share.message_id,action};
      await api.post(base+(action==="send"?"/pack-delivery":"/pack-link"),{responseMode:"data",headers:{"X-CSRF-Token":session.csrfToken},json:body});
      pushToast({tone:"success",title:action==="revoke"?"Link revoked":"Delivery queued"});setRefresh(v=>v+1);
    }catch(e){pushToast({tone:"error",title:"Delivery update unsuccessful",message:e.message});}
    finally{lock.current=false;setOperation(null);}
  };
  return <section className="travel-plan-editor-panel travel-pack-delivery" aria-label="Travel pack delivery">
    <div className="travel-plan-editor-panel__title"><h3>Delivery</h3><Button type="button" variant="secondary" icon="refresh" iconPosition="start" disabled={loading||busy} onClick={()=>setRefresh(v=>v+1)}>Refresh</Button></div>
    {loading?<AnimatedLoadingState compact title="Loading delivery" message={null}/>:error?<p role="alert">{error}</p>:data&&<>
      <p>{data.fullyPaid?"Fully paid":"Balance outstanding"} · {data.status==="delivered"?"Sent":data.status==="approved"?"Approved":"Not approved"}</p>
      {!data.deliveryEnabled&&<p>Delivery unavailable</p>}
      {data.group&&data.recipients.map(item=><p key={item.email}>{item.name} · {item.email}</p>)}
      {canDeliver&&data.shares.length===0&&data.status==="approved"&&<>
        {!data.group&&<div className="travel-plan-editor-grid"><TextField label="Traveller name" value={name} maxLength={160} onChange={e=>setName(e.target.value)}/><TextField label="Email" type="email" value={email} maxLength={254} onChange={e=>{setEmail(e.target.value);setAssignments({});}}/></div>}
        {documents.length>0&&<fieldset className="travel-pack-delivery__assignments"><legend>Booking attachment access</legend>{documents.map(doc=><div key={doc.documentId}><strong>{doc.label}</strong>{recipientOptions.filter(item=>item.email.includes("@")).map(item=><Checkbox key={item.email} label={item.name ? `${item.name} · ${item.email}` : item.email} checked={selectedEmails(doc.documentId).includes(item.email)} disabled={disabled||busy} onChange={event=>selectRecipient(doc.documentId,item.email,event.target.checked)}/>)}</div>)}</fieldset>}
      </>}
      {data.shares.map(share=>{
        const expired=new Date(share.expires_at).getTime()<=Date.now();
        const idle=!["pending","processing"].includes(share.delivery_status);
        return <div key={share.id} className="travel-pack-delivery__recipient"><strong>{share.recipient_name}</strong><p>{share.recipient_email}</p><small>{share.revoked_at?"Revoked":expired?"Expired":"Access through "+date(share.expires_at)} · {share.email_status}</small>
          {canDeliver&&<div className="travel-plan-builder__actions">
            {idle&&!expired&&data.deliveryEnabled&&data.fullyPaid&&!share.revoked_at&&<Button type="button" variant="secondary" icon="refresh" iconPosition="start" loading={pending("resend",share.id)} loadingLabel="Resending…" disabled={disabled||busy} onClick={()=>setConfirmation({action:"resend",share})}>Resend</Button>}
            {idle&&!expired&&data.deliveryEnabled&&data.fullyPaid&&<Button type="button" variant="secondary" icon="refresh" iconPosition="start" loading={pending("regenerate",share.id)} loadingLabel="Regenerating…" disabled={disabled||busy} onClick={()=>setConfirmation({action:"regenerate",share})}>Regenerate</Button>}
            {!share.revoked_at&&share.delivery_status!=="processing"&&<Button type="button" variant="secondary" icon="close" iconPosition="start" loading={pending("revoke",share.id)} loadingLabel="Revoking…" disabled={disabled||busy} onClick={()=>setConfirmation({action:"revoke",share})}>Revoke</Button>}
          </div>}
        </div>;
      })}
    </>}
    <ERPConfirmDialog open={Boolean(confirmation)} title={confirmation?.action==="revoke"?"Revoke link?":confirmation?.action==="regenerate"?"Regenerate link?":confirmation?.action==="resend"?"Resend link?":"Send travel pack?"} message={confirmation?.action==="revoke"?"Access will end.":confirmation?.action==="regenerate"?"The old link will stop working.":confirmation?.action==="resend"?"The existing link will be sent again.":"Send to the confirmed recipient(s)."} confirmLabel={confirmation?.action==="revoke"?"Revoke":confirmation?.action==="regenerate"?"Regenerate":confirmation?.action==="resend"?"Resend":"Send"} onCancel={()=>setConfirmation(null)} onConfirm={()=>void mutate()}/>
  </section>;
}
