import {useEffect,useState} from "react";
import {AnimatedLoadingState,Checkbox,FileUpload,SelectField,TextField,useToast} from "@faako/ui";
import Button from "./ActionButton.jsx";
import { imageAccept, imageProblem, isImageFile, prepareImage } from "../lib/phonePhoto.js";

const kinds=[["flight","Flight ticket"],["hotel","Hotel confirmation"],["transfer","Transfer voucher"],["activity","Activity ticket"],["booking","Booking confirmation"]];
export default function BookingAttachments({api,session,reference,section,onChange,onBusyChange}){
  const {pushToast}=useToast();
  const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[revision,setRevision]=useState(0);
  const [file,setFile]=useState(null),[kind,setKind]=useState("flight"),[label,setLabel]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState(null);
  const path="/api/agent/travel-plans/"+reference+"/booking-attachments";
  const canWrite=session.user.permissions.includes("plans.documents.write");
  useEffect(()=>{let active=true;setLoading(true);api.get(path,{responseMode:"data"}).then(value=>{if(active){setData(value);setError("");}}).catch(e=>{if(active){setData(null);setError(e.message);}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[api,path,revision]);
  useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false);},[busy,onBusyChange]);
  const add=item=>{
    if(section.content.items.some(entry=>entry.documentId===item.id)||section.content.items.length>=100)return;
    onChange({...section,content:{items:[...section.content.items,{id:crypto.randomUUID(),documentId:item.id,label:item.file_name,classification:"standard"}]}});
  };
  const upload=async()=>{
    if(busy||!data?.uploadEnabled||!canWrite||!confirmed||!label.trim()||!file)return;
    const pdf=file.type==="application/pdf";
    if(!file.size||(pdf?file.size>10*1024*1024:!isImageFile(file))){pushToast({tone:"error",title:"Choose a PDF up to 10 MB or a photo"});return;}
    setBusy(true);setProgress(null);
    try{
      // Photos of tickets and confirmations are converted to JPEG or PNG within 10 MB.
      let body=file;
      if(!pdf){try{body=await prepareImage(file,{types:["image/jpeg","image/png"],maxBytes:10*1024*1024});}catch(error){pushToast({tone:"error",title:"Upload unsuccessful",message:imageProblem(error,"10 MB")});return;}}
      const item=await api.upload(path,{body,headers:{"Content-Type":body.type,"X-CSRF-Token":session.csrfToken,"X-Booking-Kind":kind,"X-Booking-Label":encodeURIComponent(label.trim()),"X-Booking-Confirmed":"true"},onProgress:setProgress});
      add(item);setRevision(v=>v+1);setFile(null);setLabel("");setConfirmed(false);pushToast({tone:"success",title:"Booking attachment saved"});
    }catch(e){pushToast({tone:"error",title:"Upload unsuccessful",message:e.message});}
    finally{setBusy(false);setProgress(null);}
  };
  return <div className="travel-plan-section-fields">
    {section.content.items.map(item=><div key={item.id} className="travel-plan-editor-grid"><span>{item.label}</span><Button type="button" variant="secondary" disabled={busy} onClick={()=>onChange({...section,content:{items:section.content.items.filter(entry=>entry.id!==item.id)}})}>Remove</Button></div>)}
    {loading?<AnimatedLoadingState layout="list" count={2} title="Loading attachments" message={null}/>:error?<p role="alert">{error}</p>:<>
      {data?.items.filter(item=>!section.content.items.some(entry=>entry.documentId===item.id)).map(item=><div key={item.id} className="travel-plan-editor-grid"><span>{item.file_name}</span><Button type="button" disabled={busy} onClick={()=>add(item)}>Add</Button></div>)}
      {canWrite&&data?.uploadEnabled?<div className="travel-plan-editor-grid">
        <SelectField label="Booking type" value={kind} onChange={e=>setKind(e.target.value)} disabled={busy}>{kinds.map(([id,name])=><option key={id} value={id}>{name}</option>)}</SelectField>
        <TextField label="Attachment label" value={label} maxLength={120} disabled={busy} onChange={e=>setLabel(e.target.value)}/>
        <FileUpload key={revision} label="File" accept={"application/pdf,"+imageAccept()} disabled={busy} onChange={e=>setFile(e.target.files?.[0]||null)}/>
        <Checkbox label="Contains no passports, visas, identity or medical documents." checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>
        {busy && (progress === 100 ? <p className="twe-processing-status" role="status"><span className="twe-action-spinner" aria-hidden="true"/>Processing attachment…</p> : <div className="publication-progress"><label>Uploading attachment</label><progress aria-label="Attachment upload progress" max="100" value={progress??undefined}/></div>)}
        <Button type="button" disabled={busy||!file||!confirmed||!label.trim()} onClick={()=>void upload()}>Upload</Button>
      </div>:<p className="travel-plan-section-note">Secure uploads unavailable. Booking attachments only.</p>}
    </>}
  </div>;
}
