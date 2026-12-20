import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Checkbox } from "../components/ChoiceFields";
import { IconsaxIcon } from "../components/IconsaxIcon";
import { TWETravelDocument, TWETravelDocumentSection } from "../components/TWETravelDocument";
import { travelAccessUntil, travelDate, travelDateTime, travelLocalDateTime, travelMoney, travelUpdatedDate } from "./format";
import { TearTicket } from "./TearTicket";
import type { TravelChecklistGroup, TravelDocumentData, TravelDocumentFile, TravelEntry, TravelFlight, TravelPhoto, TravelSection } from "./types";

// One renderer for the private client document and the staff CMS preview, so
// staff see exactly what a client will see. Both receive the API's client
// projection. Photo loading and document downloads differ between the two
// (capability-protected vs permissioned staff media), so they are slots.
export type RenderPhotos = (photos: TravelPhoto[] | undefined, options?: { priority?: boolean }) => ReactNode;

type ViewProps = {
  kind: "proposal" | "pack";
  document: TravelDocumentData;
  renderPhotos: RenderPhotos;
  preparedFor?: string | null;
  documents?: TravelDocumentFile[];
  renderDocumentAction?: (file: TravelDocumentFile) => ReactNode;
  expiresAt?: string | null;
  updatedAt?: string | null;
  children?: ReactNode;
};

const basisLabels: Record<string, string> = { per_person: "Per person", per_group: "Per group", per_room: "Per room" };

function Lines({ items }: { items?: string[] }) {
  return items?.length ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : null;
}
function PackNote({ value }: { value?: string }) {
  return value ? <p className="private-pack__note">{value}</p> : null;
}
function TextItems({ items, isPack, renderPhotos }: { items: TravelEntry[]; isPack: boolean; renderPhotos: RenderPhotos }) {
  return <div className="private-proposal__items">{items.map((item, index) => <article key={index}>
    {isPack && item.time && <p className="private-pack__time">{item.time}</p>}
    <h3>{item.heading}</h3>
    {item.text && <p>{item.text}</p>}
    {isPack && <>
      {(item.pickup || item.estimatedCost) && <dl className="private-pack__activity-facts">
        {item.pickup && <div><dt>Pickup</dt><dd>{item.pickup}</dd></div>}
        {item.estimatedCost && <div><dt>Estimated cost</dt><dd>{item.estimatedCost}</dd></div>}
      </dl>}
      {renderPhotos(item.photos)}
      <PackNote value={item.clientNotes}/>
    </>}
  </article>)}</div>;
}
function PackChecklist({ groups }: { groups: TravelChecklistGroup[] }) {
  // Ticks are a traveller's private scratchpad; nothing is stored or sent.
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  return <div className="private-pack__checklist">{groups.filter(group => group.items.length).map((group, i) => <section key={i}><h3>{group.title}</h3>{group.items.map((item, j) => {
    const key = i + ":" + j;
    return <Checkbox key={key} label={item.label + (item.required ? " (required)" : "")} checked={Boolean(checked[key])} onChange={event => setChecked(current => ({ ...current, [key]: event.target.checked }))}/>;
  })}</section>)}</div>;
}
export function TravelFlightTicket({ flight }: { flight: TravelFlight }) {
  // A display of approved itinerary data, not a boarding pass. The stub is
  // decorative and never carries unique or sensitive booking data.
  const [torn, setTorn] = useState(false);
  const restore = useRef<HTMLButtonElement>(null);
  const detach = () => { setTorn(true); requestAnimationFrame(() => restore.current?.focus()); };
  return <article className="private-pack__flight-ticket">
    <TearTicket orientation="vertical" width={344} height={448} stubSize={92} radius={16} holes={12} holeSize={6}
      notch={5} rotate={0} tilt={false} recenter={false} torn={torn} onTear={detach}
      background="#010c33" color="#ffffff" stubBackground="#010c33" borderColor="#d8b56a"
      ariaLabel="Detach decorative ticket stub" className="private-pack__tear-ticket"
      stub={<div className="private-pack__flight-stub"><span>Travel with Ease</span><strong>{flight.flightNumber || flight.carrier}</strong></div>}>
      <div className="private-pack__flight-main">
        <div className="private-pack__flight-brand"><span>Flight details</span><span>Travel with Ease</span></div>
        <h3>{flight.carrier}{flight.flightNumber ? " · " + flight.flightNumber : ""}</h3>
        <dl className="private-pack__flight-route">
          <div><dt>Departure</dt><dd>{flight.departure.location}</dd><small>{travelLocalDateTime(flight.departure.dateTime)}</small></div>
          <div><dt>Arrival</dt><dd>{flight.arrival.location}</dd><small>{travelLocalDateTime(flight.arrival.dateTime)}</small></div>
        </dl>
        {flight.cabin && <p className="private-pack__flight-cabin">Class · {flight.cabin}</p>}
      </div>
    </TearTicket>
    {torn && <button type="button" ref={restore} className="private-pack__restore-ticket" onClick={() => setTorn(false)}>Restore stub</button>}
  </article>;
}
function SectionBody({ section, isPack, renderPhotos }: { section: TravelSection; isPack: boolean; renderPhotos: RenderPhotos }) {
  switch (section.type) {
    case "overview": return <><p>{section.content.summary}</p><Lines items={section.content.highlights}/></>;
    case "itinerary": return <div className="private-proposal__timeline">{section.content.days.map(day => <article key={day.day}>
      <p className="private-proposal__eyebrow">Day {day.day}{day.date ? " · " + travelDate(day.date) : ""}</p>
      <h3>{day.title}</h3>
      {day.summary && <p>{day.summary}</p>}
      {isPack && renderPhotos(day.photos)}
      <TextItems items={day.experiences} isPack={isPack} renderPhotos={renderPhotos}/>
      {isPack && <PackNote value={day.clientNotes}/>}
    </article>)}</div>;
    case "flights": return isPack
      ? <div className="private-pack__flight-grid">{section.content.items.map((flight, i) => <div key={i} className="private-pack__flight-entry"><TravelFlightTicket flight={flight}/><PackNote value={flight.clientNotes}/></div>)}</div>
      : <div className="private-proposal__items">{section.content.items.map((item, i) => <article key={i}><h3>{item.carrier} {item.flightNumber}</h3><p>{item.departure.location} — {item.arrival.location}</p><p>Departure: {travelDateTime(item.departure.dateTime)}<br/>Arrival: {travelDateTime(item.arrival.dateTime)}</p>{item.cabin && <p>{item.cabin}</p>}</article>)}</div>;
    case "accommodation": return <div className="private-proposal__items">{section.content.items.map((item, i) => <article key={i}>
      <h3>{item.name}</h3>
      {isPack && renderPhotos(item.photos)}
      <p>{item.location}</p>
      <p>{travelDate(item.checkIn)} — {travelDate(item.checkOut)}</p>
      {item.room && <p>{item.room}</p>}
      {isPack && <PackNote value={item.clientNotes}/>}
    </article>)}</div>;
    case "budget": {
      const c = section.content;
      return <><p>{basisLabels[c.basis]}</p><div className="private-proposal__options">{c.options.map(option => <article key={option.id}>
        <h3>{option.name}</h3>
        {option.recommended && <p className="private-proposal__eyebrow">Recommended</p>}
        {option.description && <p>{option.description}</p>}
        <p className="private-proposal__total">{travelMoney(option.totalMinor, c.currency)}</p>
        <dl>{option.lines.map((line, i) => <div key={i}><dt>{line.label} × {line.quantity}</dt><dd>{travelMoney(line.amountMinor * line.quantity, c.currency)}</dd></div>)}</dl>
      </article>)}</div></>;
    }
    case "dining": case "transportation": case "recommendations": return <TextItems items={section.content.items} isPack={isPack} renderPhotos={renderPhotos}/>;
    case "inclusions": return <div className="private-proposal__options"><article><h3>Included</h3><Lines items={section.content.included}/></article><article><h3>Not included</h3><Lines items={section.content.excluded}/></article></div>;
    case "requirements": case "packing": return isPack
      ? <PackChecklist groups={section.content.groups}/>
      : <div className="private-proposal__items">{section.content.groups.map((group, i) => <article key={i}><h3>{group.title}</h3><Lines items={group.items.map(item => item.label + (item.required ? " (required)" : ""))}/></article>)}</div>;
    case "safety": return <><dl>{section.content.emergency.map(item => <div key={item.id}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl><Lines items={section.content.guidance}/></>;
    default: return null;
  }
}
function DocumentSection({ section, isPack, renderPhotos }: { section: TravelSection; isPack: boolean; renderPhotos: RenderPhotos }) {
  return <TWETravelDocumentSection id={"section-" + section.id} tabIndex={isPack ? -1 : undefined} className="private-proposal__section" layout={section.layout || "editorial"} title={section.title}>
    <SectionBody section={section} isPack={isPack} renderPhotos={renderPhotos}/>
    {isPack && <PackNote value={section.clientNotes}/>}
  </TWETravelDocumentSection>;
}
function PackCover({ pack, preparedFor, renderPhotos }: { pack: TravelDocumentData; preparedFor?: string | null; renderPhotos: RenderPhotos }) {
  const trip = pack.trip;
  const nights = (Date.parse(trip.endDate + "T00:00:00Z") - Date.parse(trip.startDate + "T00:00:00Z")) / 86400000;
  return <section className="private-pack__cover" data-layout={pack.cover.layout || "editorial"}>
    {pack.cover.photo ? renderPhotos([pack.cover.photo], { priority: true }) : <div className="private-pack__cover-band"/>}
    <div className="private-pack__cover-inner">
      <h1>{pack.cover.headline}</h1>
      {preparedFor && <div className="private-pack__prepared"><span>Prepared for</span><strong>{preparedFor}</strong></div>}
      {pack.cover.subheading && <p>{pack.cover.subheading}</p>}
      <dl className="private-pack__trip-facts">
        <div><dt>Destination</dt><dd>{trip.destination}</dd></div>
        <div><dt>Travel dates</dt><dd>{travelDate(trip.startDate)} – {travelDate(trip.endDate)}</dd></div>
        <div><dt>Trip duration</dt><dd>{nights + 1} calendar {nights === 0 ? "day" : "days"}</dd></div>
      </dl>
    </div>
  </section>;
}
const focusTarget = (id: string) => {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
};
const quickItems = (s: TravelSection) => s.type === "flights" || s.type === "accommodation" || s.type === "transportation" ? s.content.items.length > 0 : s.type === "safety" && s.content.emergency.length > 0;
function PackContents({ pack, hasDocuments }: { pack: TravelDocumentData; hasDocuments: boolean }) {
  const details = pack.packDetails, sections = pack.sections;
  const entries = [
    ...(details?.welcome ? [{ id: "pack-welcome", title: "Welcome" }] : []),
    ...(details?.purpose || details?.practicalInfo ? [{ id: "pack-essentials", title: "Your trip at a glance" }] : []),
    ...(sections.some(quickItems) ? [{ id: "pack-quick", title: "Quick-access details" }] : []),
    ...(sections.some(s => s.type === "itinerary") ? [{ id: "pack-days", title: "Your days at a glance" }] : []),
    ...sections.map(section => ({ id: "section-" + section.id, title: section.title })),
    ...(details?.insurance ? [{ id: "pack-insurance", title: "Travel insurance" }] : []),
    ...(hasDocuments ? [{ id: "pack-documents", title: "Documents" }] : []),
    ...(pack.closing ? [{ id: "pack-closing", title: "Personal note" }] : []),
  ];
  return <nav id="pack-contents" tabIndex={-1} className="private-pack__contents" aria-label="Travel pack contents">
    <h2>What's inside</h2>
    <div className="private-pack__contents-list">
      {entries.map((entry, index) => <button type="button" key={entry.id} onClick={() => focusTarget(entry.id)}><span className="private-pack__contents-number">{String(index + 1).padStart(2, "0")}</span><span>{entry.title}</span><span aria-hidden="true"><IconsaxIcon name="ArrowRight4"/></span></button>)}
    </div>
  </nav>;
}
function PackAtAGlance({ sections }: { sections: TravelSection[] }) {
  const flights = sections.flatMap(s => s.type === "flights" ? s.content.items : []);
  const hotels = sections.flatMap(s => s.type === "accommodation" ? s.content.items : []);
  const days = sections.flatMap(s => s.type === "itinerary" ? s.content.days : []);
  const transfers = sections.flatMap(s => s.type === "transportation" ? s.content.items : []);
  const contacts = sections.flatMap(s => s.type === "safety" ? s.content.emergency : []);
  return <>
    {(flights.length > 0 || hotels.length > 0 || transfers.length > 0 || contacts.length > 0) && <section id="pack-quick" tabIndex={-1} className="private-proposal__section private-pack__quick" aria-label="Quick-access details">
      <h2>Quick-access details</h2>
      {flights.length > 0 && <div className="private-pack__quick-flights"><h3>Your flights</h3>{flights.map((flight, index) => <div key={index}><strong>{flight.departure.location} → {flight.arrival.location}</strong><p>{flight.carrier} {flight.flightNumber} · {travelDateTime(flight.departure.dateTime)}</p></div>)}</div>}
      {hotels.length > 0 && <div className="private-pack__quick-stays"><h3>Your accommodation</h3>{hotels.map((hotel, index) => <div key={index}><strong>{hotel.name}</strong><p>{hotel.location}</p><p>{travelDate(hotel.checkIn)} – {travelDate(hotel.checkOut)}</p></div>)}</div>}
      {transfers.length > 0 && <div className="private-pack__quick-stays"><h3>Getting around</h3>{transfers.map((item, i) => <div key={i}><strong>{item.heading}</strong></div>)}</div>}
      {contacts.length > 0 && <dl>{contacts.map((item, i) => <div key={i}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
    </section>}
    {days.length > 0 && <section id="pack-days" tabIndex={-1} className="private-proposal__section"><h2>Your days at a glance</h2><div className="private-pack__day-list">{days.map((day, index) => <div key={index}><div><strong>Day {day.day}</strong>{day.date && <small>{travelDate(day.date)}</small>}</div><p>{day.title}</p></div>)}</div></section>}
  </>;
}
function fileSummary(file: TravelDocumentFile) {
  const type = file.mimeType ? (file.mimeType === "application/pdf" ? "PDF" : "Image") : "";
  const size = typeof file.byteSize === "number" ? Math.max(1, Math.round(file.byteSize / 1024)) + " KB" : "";
  return [type, size].filter(Boolean).join(" · ");
}

export function TravelDocumentView({ kind, document: doc, renderPhotos, preparedFor, documents = [], renderDocumentAction, expiresAt, updatedAt, children }: ViewProps) {
  const isPack = kind === "pack";
  const details = doc.packDetails;
  const accessUntil = isPack && expiresAt ? travelAccessUntil(expiresAt) : "";
  return <TWETravelDocument as="div" className={"private-proposal__document" + (isPack ? " private-pack__document" : "")} kind={kind} layout={doc.cover.layout || "editorial"}>
    {isPack
      ? <PackCover pack={doc} preparedFor={preparedFor} renderPhotos={renderPhotos}/>
      : <section className="private-proposal__cover" data-layout={doc.cover.layout || "editorial"}><p className="private-proposal__eyebrow">Your group proposal</p><h1>{doc.cover.headline}</h1>{doc.cover.subheading && <p>{doc.cover.subheading}</p>}<p>{doc.trip.destination} · {travelDate(doc.trip.startDate)} — {travelDate(doc.trip.endDate)}</p></section>}
    {isPack && <>
      <PackContents pack={doc} hasDocuments={documents.length > 0}/>
      {details?.welcome && <TWETravelDocumentSection id="pack-welcome" tabIndex={-1} className="private-proposal__section" title={<>Welcome{preparedFor ? ", " + preparedFor : ""}</>}><p className="private-pack__personal-note">{details.welcome}</p></TWETravelDocumentSection>}
      {(details?.purpose || details?.practicalInfo) && <TWETravelDocumentSection id="pack-essentials" tabIndex={-1} className="private-proposal__section" title="Your trip at a glance">
        {details.purpose && <p><strong>Trip purpose:</strong> {details.purpose}</p>}
        <p>{doc.trip.destination} · {travelDate(doc.trip.startDate)} – {travelDate(doc.trip.endDate)}</p>
        {details.practicalInfo && <p className="private-pack__multiline">{details.practicalInfo}</p>}
      </TWETravelDocumentSection>}
      <PackAtAGlance sections={doc.sections}/>
    </>}
    {doc.sections.map(section => <DocumentSection key={section.id} section={section} isPack={isPack} renderPhotos={renderPhotos}/>)}
    {isPack && details?.insurance && <TWETravelDocumentSection id="pack-insurance" tabIndex={-1} className="private-proposal__section" title="Travel insurance"><p className="private-pack__multiline">{details.insurance}</p></TWETravelDocumentSection>}
    {isPack && documents.length > 0 && <TWETravelDocumentSection id="pack-documents" tabIndex={-1} className="private-proposal__section" title="Documents"><div className="private-pack__document-list">{documents.map(file => <article key={file.id}>
      <div><strong>{file.label}</strong>{file.description && <p>{file.description}</p>}{fileSummary(file) && <small>{fileSummary(file)}</small>}</div>
      {renderDocumentAction?.(file)}
    </article>)}</div></TWETravelDocumentSection>}
    {doc.closing && <section id={isPack ? "pack-closing" : undefined} tabIndex={isPack ? -1 : undefined} className={isPack ? "private-pack__closing" : "private-proposal__section"}>
      <h2>{doc.closing.heading}</h2>
      <p className={isPack ? "private-pack__personal-note" : undefined}>{doc.closing.message}</p>
      {isPack && doc.closing.photo && renderPhotos([doc.closing.photo])}
    </section>}
    {isPack && <button type="button" className="private-pack__back-contents" onClick={() => focusTarget("pack-contents")}>Back to contents</button>}
    {accessUntil && <p className="private-proposal__hint">Available through {accessUntil} (Ghana time).</p>}
    {updatedAt && <p className="private-proposal__hint">Last updated {travelUpdatedDate(updatedAt)}.</p>}
    {children}
  </TWETravelDocument>;
}
