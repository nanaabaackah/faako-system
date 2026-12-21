import { useEffect,useRef,useState } from "react";
import { fetchPackPhoto } from "../lib/proposal-client.js";

// Saving as PDF needs every photo, not only those scrolled into view.
export const PACK_PRINT_EVENT="twe-pack-prepare-print";

function PackPhoto({api,link,photo,priority=false}){
  const element=useRef(null);
  const [visible,setVisible]=useState(priority);
  const [url,setUrl]=useState("");
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(priority||visible)return undefined;
    if(typeof IntersectionObserver==="undefined"){setVisible(true);return undefined;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}
    },{rootMargin:"300px"});
    if(element.current)observer.observe(element.current);
    const reveal=()=>{setVisible(true);observer.disconnect();};
    window.addEventListener(PACK_PRINT_EVENT,reveal);
    window.addEventListener("beforeprint",reveal);
    return ()=>{observer.disconnect();window.removeEventListener(PACK_PRINT_EVENT,reveal);window.removeEventListener("beforeprint",reveal);};
  },[priority,visible]);
  useEffect(()=>{
    if(!visible&&!priority)return undefined;
    const abort=new AbortController();
    let objectUrl="";
    setUrl("");setFailed(false);
    fetchPackPhoto(api,link,photo.ref,abort.signal).then(blob=>{
      if(abort.signal.aborted)return;
      objectUrl=URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(()=>{if(!abort.signal.aborted)setFailed(true);});
    return ()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[api,link,photo.ref,visible,priority]);
  return <figure ref={element} className="private-pack__photo">
    {url?<img src={url} alt={photo.alt} decoding="async" onError={()=>{setFailed(true);setUrl("");}}/>:<div className="private-pack__photo-placeholder" data-pending={failed?undefined:true} role={failed?"status":undefined}>{failed?"Photo unavailable":null}</div>}
    {photo.caption&&<figcaption>{photo.caption}</figcaption>}
  </figure>;
}
export default function PackPhotos({api,link,photos=[],priority=false}){
  if(!photos.length)return null;
  return <div className="private-pack__photos" data-single={photos.length===1||undefined}>{photos.map((photo,index)=><PackPhoto key={photo.ref+":"+index} api={api} link={link} photo={photo} priority={priority}/>)}</div>;
}
