import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { IconsaxIcon } from "../components/IconsaxIcon";
import { departureTimePassed, flightDepartureInstant, flightDirectionLabels, flightDuration, flightsByDeparture } from "./flights";
import { travelLocalDateTime } from "./format";
import { TearTicket } from "./TearTicket";
import type { TravelFlight } from "./types";

const HOUR = 3600000;

// Derived from the itinerary on every device; nothing is stored or sent.
function useDepartureTimePassed(flight: TravelFlight) {
  const [now, setNow] = useState(() => Date.now());
  const instant = flightDepartureInstant(flight);
  const passed = departureTimePassed(flight, now);
  useEffect(() => {
    if (passed || instant === null) return undefined;
    const check = () => setNow(Date.now());
    // Long timers drift while a device sleeps, so re-check hourly and on return.
    const timer = setTimeout(check, Math.min(HOUR, Math.max(0, instant - Date.now()) + 20));
    document.addEventListener("visibilitychange", check);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", check); };
  }, [passed, instant, now]);
  return passed;
}

export function TravelFlightTicket({ flight }: { flight: TravelFlight }) {
  // A display of approved itinerary data, not a boarding pass. The stub is
  // decorative and never carries unique or sensitive booking data.
  const passed = useDepartureTimePassed(flight);
  const [detached, setDetached] = useState(false);
  const article = useRef<HTMLElement>(null);
  const detach = () => { setDetached(true); requestAnimationFrame(() => article.current?.focus({ preventScroll: true })); };
  const summary = [flight.cabin && "Class · " + flight.cabin, flightDuration(flight)].filter(Boolean).join(" · ");
  return <article className="private-pack__flight-ticket" ref={article} tabIndex={-1}>
    <TearTicket orientation="vertical" width={344} height={448} stubSize={92} radius={16} holes={12} holeSize={6}
      notch={5} rotate={0} tilt={false} recenter={false} torn={passed || detached} onTear={detach}
      background="#010c33" color="#ffffff" stubBackground="#010c33" borderColor="#d8b56a" strokePerforation={false}
      ariaLabel="Detach decorative ticket stub" className="private-pack__tear-ticket"
      stub={<div className="private-pack__flight-stub"><span>Travel with Ease</span><strong>{flight.flightNumber || flight.carrier}</strong></div>}>
      <div className="private-pack__flight-main">
        <div className="private-pack__flight-brand"><span>{flight.direction ? flightDirectionLabels[flight.direction] : "Flight details"}</span><span>Travel with Ease</span></div>
        <h3>{flight.carrier}{flight.flightNumber ? " · " + flight.flightNumber : ""}</h3>
        <dl className="private-pack__flight-route">
          <div><dt>Departure</dt><dd data-long={flight.departure.location.length > 24 || undefined}>{flight.departure.code ? <><span className="private-pack__airport-code">{flight.departure.code}</span> {flight.departure.location}</> : flight.departure.location}</dd><small>{travelLocalDateTime(flight.departure.dateTime, flight.departure.timeZone)}{flight.departure.terminal ? " · Terminal " + flight.departure.terminal : ""}</small></div>
          <div><dt>Arrival</dt><dd data-long={flight.arrival.location.length > 24 || undefined}>{flight.arrival.code ? <><span className="private-pack__airport-code">{flight.arrival.code}</span> {flight.arrival.location}</> : flight.arrival.location}</dd><small>{travelLocalDateTime(flight.arrival.dateTime, flight.arrival.timeZone)}{flight.arrival.terminal ? " · Terminal " + flight.arrival.terminal : ""}</small></div>
        </dl>
        {summary && <p className="private-pack__flight-cabin">{summary}</p>}
      </div>
    </TearTicket>
  </article>;
}

// One horizontal row at every size. Only the row scrolls, never the page.
export function FlightTicketRow({ flights, renderDetails }: { flights: TravelFlight[]; renderDetails: (flight: TravelFlight) => ReactNode }) {
  const track = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ overflow: false, start: true, end: true });
  const measure = () => {
    const el = track.current;
    if (!el) return;
    const room = el.scrollWidth - el.clientWidth;
    const next = { overflow: room > 1, start: el.scrollLeft <= 1, end: el.scrollLeft >= room - 1 };
    setEdge(current => current.overflow === next.overflow && current.start === next.start && current.end === next.end ? current : next);
  };
  useEffect(() => {
    measure();
    const el = track.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [flights.length]);
  const move = (step: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const offsets = [...el.children].map(child => (child as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft);
    const left = step > 0 ? offsets.find(value => value > el.scrollLeft + 8) : offsets.filter(value => value < el.scrollLeft - 8).pop();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: left ?? (step > 0 ? el.scrollWidth : 0), behavior: reduce ? "auto" : "smooth" });
  };
  return <div className="private-pack__flights" role="group" aria-label="Flights in departure order">
    {edge.overflow && <div className="private-pack__flight-nav">
      <button type="button" aria-label="Previous flight" aria-disabled={edge.start || undefined} onClick={() => move(-1)}><IconsaxIcon name="ArrowLeft4"/></button>
      <button type="button" aria-label="Next flight" aria-disabled={edge.end || undefined} onClick={() => move(1)}><IconsaxIcon name="ArrowRight4"/></button>
    </div>}
    <ul ref={track} className="private-pack__flight-track" tabIndex={edge.overflow ? 0 : undefined} aria-label={edge.overflow ? "Flights, scroll sideways for more" : undefined} onScroll={measure}>
      {flightsByDeparture(flights).map((flight, index) => <li key={[flight.carrier, flight.flightNumber, flight.departure.location, flight.departure.dateTime, flight.departure.timeZone, index].join("|")} className="private-pack__flight-entry">
        <TravelFlightTicket flight={flight}/>{renderDetails(flight)}
      </li>)}
    </ul>
  </div>;
}
