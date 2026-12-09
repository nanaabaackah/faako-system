import { useEffect, useState } from "react";
import { AnimatedLoadingState } from "@faako/ui";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import { AssetThumbnail } from "./MediaLibrary.jsx";
import Button from "./ActionButton.jsx";
import "../styles/content-changes.css";

function ChangeValue({ value, api }) {
  if (value === null || value === undefined) return <span className="twe-change-empty">Not set</span>;
  if (Array.isArray(value)) return <div className="twe-change-images">{value.map((item,index)=><ChangeValue key={index} value={item} api={api}/>)}</div>;
  if (typeof value === "object" && value.mediaId)
    return <AssetThumbnail api={api} id={value.mediaId} configured={true} />;
  return <span>{String(value)}</span>;
}

export default function ContentChanges({ api, path }) {
  const [open,setOpen]=useState(false);
  const [result,setResult]=useState(null);
  const [error,setError]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!open) return;
    let active=true;
    setResult(null);
    setError(false);
    api.get(path,{responseMode:"data"}).then(value=>{
      if(!Array.isArray(value?.changes)) throw new Error("Invalid comparison.");
      if(active) setResult(value);
    }).catch(()=>{if(active) setError(true);});
    return ()=>{active=false;};
  },[api,path,open,attempt]);
  const groups=new Map();
  for(const change of result?.changes || []){
    const label=[change.page,change.section].filter(Boolean).join(" · ");
    if(!groups.has(label)) groups.set(label,[]);
    groups.get(label).push(change);
  }
  return <div className="twe-content-changes">
    <HistoryDisclosure title={result?.available ? `${result.changes.length} ${result.changes.length===1?"change":"changes"}` : "Changes"} onToggle={event=>setOpen(event.currentTarget.open)}>
      {open && (error ? <Button type="button" icon="refresh" onClick={()=>setAttempt(value=>value+1)}>Retry comparison</Button>
        : !result ? <AnimatedLoadingState compact title="Loading changes"/>
        : !result.available ? <p>{result.reason || "Comparison unavailable."}</p>
        : !result.changes.length ? <p>No content changes</p>
        : [...groups].map(([section,changes])=><section key={section} className="twe-change-group">
          <h4>{section}</h4>
          {changes.map((change,index)=><div key={index} className="twe-change-field">
            <div className="twe-change-heading"><strong>{change.field}</strong><small>{change.type==="added"?"Added":change.type==="removed"?"Removed":"Modified"}</small></div>
            <div className="twe-change-values">
              <div className="twe-change-before"><small>{result.beforeLabel}</small><ChangeValue value={change.before} api={api}/></div>
              <div className="twe-change-after"><small>{result.afterLabel}</small><ChangeValue value={change.after} api={api}/></div>
            </div>
          </div>)}
        </section>))}
    </HistoryDisclosure>
  </div>;
}
