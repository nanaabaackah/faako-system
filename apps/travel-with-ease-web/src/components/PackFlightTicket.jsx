import { useRef,useState } from "react";
import TearTicket from "./TearTicket.jsx";

// The ticket is a display of approved itinerary data, not a boarding pass.
// Its stub is decorative and never carries unique or sensitive booking data.
const localDateTime=value=>{
  if(typeof value!=="string")return "";
  const match=/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if(!match)return value;
  const date=new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(match[1]+"T00:00:00Z"));
  return date+" · "+match[2]+" "+(match[3]==="Z"?"UTC":"UTC"+match[3]);
};
export default function PackFlightTicket({flight}) {
  const [torn,setTorn]=useState(false),restore=useRef(null);
  const detach=()=>{setTorn(true);requestAnimationFrame(()=>restore.current?.focus());};
  return <article className="private-pack__flight-ticket">
    <TearTicket orientation="vertical" width={344} height={448} stubSize={92} radius={16} holes={12} holeSize={6}
      notch={5} rotate={0} tilt={false} parallax={0} recenter={false} torn={torn} onTear={detach}
      background="#010c33" color="#ffffff" stubBackground="#010c33" borderColor="#d8b56a"
      ariaLabel="Detach decorative ticket stub" className="private-pack__tear-ticket"
      stub={<div className="private-pack__flight-stub"><span>Travel with Ease</span><strong>{flight.flightNumber||flight.carrier}</strong></div>}>
      <div className="private-pack__flight-main">
        <div className="private-pack__flight-brand"><span>Flight details</span><span>Travel with Ease</span></div>
        <h3>{flight.carrier}{flight.flightNumber?" · "+flight.flightNumber:""}</h3>
        <dl className="private-pack__flight-route">
          <div><dt>Departure</dt><dd>{flight.departure.location}</dd><small>{localDateTime(flight.departure.dateTime)}</small></div>
          <div><dt>Arrival</dt><dd>{flight.arrival.location}</dd><small>{localDateTime(flight.arrival.dateTime)}</small></div>
        </dl>
        {flight.cabin&&<p className="private-pack__flight-cabin">Class · {flight.cabin}</p>}
      </div>
    </TearTicket>
    {torn&&<button type="button" ref={restore} className="private-pack__restore-ticket" onClick={()=>setTorn(false)}>Restore stub</button>}
  </article>;
}
