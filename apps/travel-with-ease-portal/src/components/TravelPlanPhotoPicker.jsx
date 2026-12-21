import { useState } from "react";
import { TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import MediaLibrary from "./MediaLibrary.jsx";

export function DraftPhotos({photos=[]}) {
  if(!photos.length)return null;
  return <div className="travel-plan-draft-photos">{photos.map((photo,index)=><figure key={photo.mediaId+":"+index}><img src={`/api/agent/media/${photo.mediaId}/preview`} alt={photo.alt||"Trip photo"} loading="lazy"/>{photo.caption&&<figcaption>{photo.caption}</figcaption>}</figure>)}</div>;
}

const fromAsset=(item,caption="")=>({mediaId:item.id,alt:String(item.alt_text||"Trip photo").slice(0,500),caption});

export default function TravelPlanPhotoPicker({api,session,photos=[],onChange,label="Trip photos",maximum=12,single=false}){
  const [picker,setPicker]=useState(null);
  const update=(index,patch)=>onChange(photos.map((photo,i)=>i===index?{...photo,...patch}:photo));
  return <div className="travel-plan-photo-picker">
    <div className="travel-plan-field-list__heading"><h4>{label}</h4>{photos.length<maximum&&<Button type="button" icon="media" onClick={()=>setPicker(photos.length)}>{single?"Choose image":"Add photos"}</Button>}</div>
    {photos.map((photo,index)=><div className="travel-plan-photo-picker__row" key={photo.mediaId+":"+index}>
      <img src={`/api/agent/media/${photo.mediaId}/preview`} alt={photo.alt||"Selected image"} loading="lazy"/>
      <div className="travel-plan-photo-picker__fields">
        {!single&&<><TextField label="Alternative text" required maxLength={500} value={photo.alt||""} onChange={event=>update(index,{alt:event.target.value})}/><TextField label="Caption" maxLength={500} value={photo.caption||""} onChange={event=>update(index,{caption:event.target.value})}/></>}
        <div className="travel-plan-photo-picker__actions"><Button type="button" icon="media" variant="secondary" onClick={()=>setPicker(index)}>Replace</Button><Button type="button" icon="close" variant="ghost" onClick={()=>onChange(photos.filter((_,i)=>i!==index))}>Remove</Button></div>
      </div>
    </div>)}
    {picker!==null&&<MediaLibrary api={api} session={session} assetKind="photo" onClose={()=>setPicker(null)} {...(single||picker<photos.length?{
      // Cover and closing images, and Replace, take exactly one.
      modalTitle:"Choose a trip photo",
      initialMediaId:photos[picker]?.mediaId,
      onSelect:item=>{
        const next=[...photos];
        next[picker]=fromAsset(item,photos[picker]?.caption);
        onChange(next);setPicker(null);
      },
    }:{
      modalTitle:"Add trip photos",
      maximumSelection:maximum-photos.length,
      usedIds:photos.map(photo=>photo.mediaId),
      onSelectMany:items=>{onChange([...photos,...items.map(item=>fromAsset(item))].slice(0,maximum));setPicker(null);},
    })}/>}
  </div>;
}
