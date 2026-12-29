import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { Checkbox } from "../components/ChoiceFields";
import { IconsaxIcon } from "../components/IconsaxIcon";
import type { IconsaxName } from "../components/IconsaxIcon";
import { TWETravelDocument, TWETravelDocumentSection } from "../components/TWETravelDocument";
import { travelAccessUntil, travelDate, travelDestinations, travelLocalDateTime, travelMoney, travelNights, travelPriceLevel, travelPriceSymbol, travelUpdatedDate, travelWeekdayDate } from "./format";
import { flightSeatFact, flightsByDeparture } from "./flights";
import { FlightTicketRow } from "./FlightTickets";
import type { TravelChecklistGroup, TravelDocumentData, TravelDocumentFile, TravelEntry, TravelFact, TravelFlight, TravelPhoto, TravelSection, TravelSpendingItem, TravelStay } from "./types";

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
  // Controls shown above the document on screen only, e.g. "Save as PDF".
  actions?: ReactNode;
  // The traveller's post-trip feedback form, shown once the trip has ended.
  feedback?: ReactNode;
  children?: ReactNode;
};

const basisLabels: Record<string, string> = { per_person: "Per person", per_group: "Per group", per_room: "Per room" };

function Lines({ items }: { items?: string[] }) {
  return items?.length ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : null;
}
function IconLines({ items, icon }: { items?: string[]; icon: IconsaxName }) {
  return items?.length ? <ul className="private-pack__icon-list" data-icon={icon}>{items.map((item, index) => <li key={index}><IconsaxIcon name={icon}/><span>{item}</span></li>)}</ul> : null;
}
// Common "know before you go" labels get an icon; anything else stays a plain label.
const factIcons: [RegExp, IconsaxName][] = [[/currenc|money|cash|atm/i, "Moneys"], [/language/i, "Translate"], [/time ?zone|local time/i, "Clock"], [/power|plug|voltage|electric|socket/i, "Flash"], [/tip/i, "Wallet"], [/emergenc|police|ambulance|phone/i, "Call"], [/weather|climate|season/i, "Global"]];
const factIcon = (label: string) => factIcons.find(([pattern]) => pattern.test(label))?.[1];
// Numbers that look like phone numbers become tap-to-call links.
const phoneHref = (value: string) => /^\+?[\d\s().-]{6,24}$/.test(value.trim()) && (value.match(/\d/g) || []).length >= 6 ? "tel:" + value.replace(/[^+\d]/g, "") : undefined;
function Contact({ label, value }: { label: string; value: string }) {
  const href = phoneHref(value);
  return <div className="private-pack__contact"><span className="private-pack__icon" aria-hidden="true"><IconsaxIcon name="Call"/></span><div><span>{label}</span>{href ? <a href={href}>{value}</a> : <strong>{value}</strong>}</div></div>;
}
function PackNote({ value }: { value?: string }) {
  return value ? <p className="private-pack__note">{value}</p> : null;
}
// Label/value pairs; empty values are skipped so optional fields add no blank rows.
function Facts({ items, className = "private-pack__facts" }: { items: [string, ReactNode][]; className?: string }) {
  const shown = items.filter(([, value]) => value !== undefined && value !== null && value !== "" && value !== false);
  return shown.length ? <dl className={className}>{shown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null;
}
function FactGrid({ items }: { items: TravelFact[] }) {
  return <dl className="private-pack__fact-grid">{items.map((item, i) => {
    const icon = factIcon(item.label);
    return <div key={i}><dt>{icon && <IconsaxIcon name={icon}/>}{item.label}</dt><dd>{item.value}</dd></div>;
  })}</dl>;
}
const DocumentCurrency = createContext<string | undefined>(undefined);
function PriceLevel({ level }: { level: number }) {
  const currency = useContext(DocumentCurrency), sign = travelPriceSymbol(currency);
  return <span className="private-pack__price-level" aria-label={"Price level " + level + " of 4"}>{sign ? <>{sign.repeat(level)}<span aria-hidden="true">{sign.repeat(4 - level)}</span></> : travelPriceLevel(level, currency)}</span>;
}
const airport = (place: { location: string; code?: string }) => place.code ? place.code : place.location;
function TextItems({ items, isPack, renderPhotos }: { items: TravelEntry[]; isPack: boolean; renderPhotos: RenderPhotos }) {
  return <div className="private-proposal__items">{items.map((item, index) => <article key={index} data-timed={isPack && item.time ? true : undefined}>
    {isPack && item.time && <p className="private-pack__time">{item.time}</p>}
    <h3>{item.heading}</h3>
    {(item.cuisine || item.priceLevel) && <p className="private-pack__cuisine">{item.cuisine}{item.cuisine && item.priceLevel ? " · " : ""}{item.priceLevel ? <PriceLevel level={item.priceLevel}/> : null}</p>}
    {item.text && <p>{item.text}</p>}
    {isPack && <>
      {(item.pickup || item.estimatedCost) && <dl className="private-pack__activity-facts">
        {item.pickup && <div><dt>Get there</dt><dd>{item.pickup}</dd></div>}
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
function FlightDetails({ flight }: { flight: TravelFlight }) {
  return <>
    <Facts items={[["Booking reference", flight.bookingReference], ["Stops", flight.stops], flightSeatFact(flight), ["Check-in", flight.checkIn], ["Cabin baggage", flight.cabinBaggage], ["Checked baggage", flight.holdBaggage]]}/>
    {flight.policies?.length ? <div className="private-pack__policies"><h4>Before you fly</h4><Lines items={flight.policies}/></div> : null}
  </>;
}
function StayCard({ item, isPack, renderPhotos }: { item: TravelStay; isPack: boolean; renderPhotos: RenderPhotos }) {
  const nights = travelNights(item.checkIn, item.checkOut);
  return <article className="private-pack__stay" data-photo={isPack && item.photos?.length ? true : undefined}>
    {isPack && renderPhotos(item.photos)}
    <div className="private-pack__stay-body">
    <h3>{item.name}</h3>
    <p>{item.location}</p>
    <p>{travelDate(item.checkIn)} — {travelDate(item.checkOut)}{isPack && nights ? " · " + nights + (nights === 1 ? " night" : " nights") : ""}</p>
    {item.room && <p>{item.room}</p>}
    {isPack && <>
      <Facts items={[["Confirmation", item.bookingReference], ["Check-in", item.checkInTime && "From " + item.checkInTime], ["Check-out", item.checkOutTime && "By " + item.checkOutTime],
        ["Phone", item.phone && <a href={"tel:" + item.phone.replace(/[^+\d]/g, "")}>{item.phone}</a>], ["Email", item.email && <a href={"mailto:" + item.email}>{item.email}</a>],
        ["Directions", item.directionsUrl && <a href={item.directionsUrl} target="_blank" rel="noopener noreferrer">Open map</a>]]}/>
      {item.inclusions?.length ? <div className="private-pack__inclusions"><h4>Included in your stay</h4><Lines items={item.inclusions}/></div> : null}
      {item.arrivalTransfer && <p className="private-pack__multiline"><strong>Getting there from the airport:</strong> {item.arrivalTransfer}</p>}
      <PackNote value={item.clientNotes}/>
    </>}
    </div>
  </article>;
}
function Spending({ currency, items }: { currency: string; items: TravelSpendingItem[] }) {
  const estimated = items.reduce((total, item) => total + item.estimatedMinor, 0);
  const hasActual = items.some(item => item.actualMinor !== undefined);
  const actual = items.reduce((total, item) => total + (item.actualMinor ?? 0), 0);
  return <div className="private-pack__table-wrap"><table className="private-pack__spending">
    <thead><tr><th scope="col">Category</th><th scope="col">Estimated</th>{hasActual && <th scope="col">Actual</th>}<th scope="col">Notes</th></tr></thead>
    <tbody>{items.map((item, i) => <tr key={i}><th scope="row">{item.category}</th><td>{travelMoney(item.estimatedMinor, currency)}</td>{hasActual && <td>{item.actualMinor === undefined ? "" : travelMoney(item.actualMinor, currency)}</td>}<td>{item.notes}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th><td>{travelMoney(estimated, currency)}</td>{hasActual && <td>{travelMoney(actual, currency)}</td>}<td/></tr></tfoot>
  </table></div>;
}
const dayId = (sectionId: string, day: number) => "day-" + sectionId + "-" + day;
function SectionBody({ section, isPack, renderPhotos }: { section: TravelSection; isPack: boolean; renderPhotos: RenderPhotos }) {
  switch (section.type) {
    case "overview": return <><p>{section.content.summary}</p><Lines items={section.content.highlights}/></>;
    case "itinerary": return <div className="private-proposal__timeline">{section.content.days.map(day => <article key={day.day} id={isPack ? dayId(section.id, day.day) : undefined} tabIndex={isPack ? -1 : undefined}>
      <p className="private-proposal__eyebrow">Day {day.day}{day.date ? " · " + (isPack ? travelWeekdayDate(day.date) : travelDate(day.date)) : ""}{day.city ? " · " + day.city : ""}</p>
      <h3>{day.title}</h3>
      {day.summary && <p>{day.summary}</p>}
      {isPack && renderPhotos(day.photos)}
      <TextItems items={day.experiences} isPack={isPack} renderPhotos={renderPhotos}/>
      {isPack && <PackNote value={day.clientNotes}/>}
    </article>)}</div>;
    case "flights": return isPack
      ? <FlightTicketRow flights={section.content.items} renderDetails={flight => <><FlightDetails flight={flight}/><PackNote value={flight.clientNotes}/></>}/>
      : <div className="private-proposal__items">{section.content.items.map((item, i) => <article key={i}><h3>{item.carrier} {item.flightNumber}</h3><p>{item.departure.location} — {item.arrival.location}{item.stops ? " · " + item.stops : ""}</p><p>Departure: {travelLocalDateTime(item.departure.dateTime, item.departure.timeZone)}<br/>Arrival: {travelLocalDateTime(item.arrival.dateTime, item.arrival.timeZone)}</p>{item.cabin && <p>{item.cabin}</p>}</article>)}</div>;
    case "accommodation": return <div className="private-proposal__items">{section.content.items.map((item, i) => <StayCard key={i} item={item} isPack={isPack} renderPhotos={renderPhotos}/>)}</div>;
    case "budget": {
      const c = section.content;
      return <><p>{basisLabels[c.basis]}</p><div className="private-proposal__options">{c.options.map(option => <article key={option.id} data-recommended={option.recommended ? true : undefined}>
        <h3>{option.name}</h3>
        {option.recommended && <p className="private-proposal__eyebrow">Recommended</p>}
        {option.description && <p>{option.description}</p>}
        <p className="private-proposal__total">{travelMoney(option.totalMinor, c.currency)}</p>
        <dl>{option.lines.map((line, i) => <div key={i}><dt>{line.label} × {line.quantity}</dt><dd>{travelMoney(line.amountMinor * line.quantity, c.currency)}</dd></div>)}</dl>
      </article>)}</div></>;
    }
    case "dining": case "transportation": case "recommendations": return <TextItems items={section.content.items} isPack={isPack} renderPhotos={renderPhotos}/>;
    case "inclusions": return <div className="private-proposal__options private-pack__inclusion-columns"><article><h3>Included</h3><IconLines icon="TickCircle" items={section.content.included}/></article><article><h3>Not included</h3><IconLines icon="CloseCircle" items={section.content.excluded}/></article></div>;
    case "requirements": case "packing": return isPack
      ? <PackChecklist groups={section.content.groups}/>
      : <div className="private-proposal__items">{section.content.groups.map((group, i) => <article key={i}><h3>{group.title}</h3><Lines items={group.items.map(item => item.label + (item.required ? " (required)" : ""))}/></article>)}</div>;
    case "safety": return <>
      {section.content.emergency.length > 0 && <div className="private-pack__contacts">{section.content.emergency.map(item => <Contact key={item.id} label={item.label} value={item.value}/>)}</div>}
      {section.content.guidance.length > 0 && <ol className="private-pack__numbered">{section.content.guidance.map((item, i) => <li key={i}>{item}</li>)}</ol>}
      {(section.content.dos?.length || section.content.donts?.length) ? <div className="private-pack__dos">
        {section.content.dos?.length ? <article><h3>Do</h3><IconLines icon="TickCircle" items={section.content.dos}/></article> : null}
        {section.content.donts?.length ? <article><h3>Don't</h3><IconLines icon="CloseCircle" items={section.content.donts}/></article> : null}
      </div> : null}
    </>;
    case "essentials": return <FactGrid items={section.content.items}/>;
    case "spending": return <Spending currency={section.content.currency} items={section.content.items}/>;
    default: return null;
  }
}
function DocumentSection({ section, isPack, renderPhotos }: { section: TravelSection; isPack: boolean; renderPhotos: RenderPhotos }) {
  return <TWETravelDocumentSection id={"section-" + section.id} tabIndex={isPack ? -1 : undefined} className={"private-proposal__section private-proposal__section--" + section.type} layout={section.layout || "editorial"} title={section.title}>
    {isPack && section.summary && <p className="private-pack__section-summary">{section.summary}</p>}
    <SectionBody section={section} isPack={isPack} renderPhotos={renderPhotos}/>
    {isPack && <PackNote value={section.clientNotes}/>}
  </TWETravelDocumentSection>;
}
function PackCover({ pack, preparedFor, renderPhotos }: { pack: TravelDocumentData; preparedFor?: string | null; renderPhotos: RenderPhotos }) {
  const trip = pack.trip;
  const nights = (Date.parse(trip.endDate + "T00:00:00Z") - Date.parse(trip.startDate + "T00:00:00Z")) / 86400000;
  return <section className="private-pack__cover" data-layout={pack.cover.layout || "editorial"} data-photo={pack.cover.photo ? true : undefined}>
    {pack.cover.photo && renderPhotos([pack.cover.photo], { priority: true })}
    <div className="private-pack__cover-inner">
      <h1>{pack.cover.headline}</h1>
      {preparedFor && <div className="private-pack__prepared"><span>Prepared for</span><strong>{preparedFor}</strong></div>}
      {pack.cover.subheading && <p>{pack.cover.subheading}</p>}
      <dl className="private-pack__trip-facts">
        <div><dt>Destination</dt><dd>{trip.destination}</dd></div>
        <div><dt>Travel dates</dt><dd>{travelDate(trip.startDate)} – {travelDate(trip.endDate)}</dd></div>
        <div><dt>Trip duration</dt><dd>{nights + 1} calendar {nights === 0 ? "day" : "days"}</dd></div>
        {trip.travellerCount ? <div><dt>Travellers</dt><dd>{trip.travellerCount}</dd></div> : null}
      </dl>
    </div>
  </section>;
}
const focusTarget = (id: string) => {
  const target = document.getElementById(id);
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
};
const quickItems = (s: TravelSection) => s.type === "flights" || s.type === "accommodation" || s.type === "transportation" ? s.content.items.length > 0 : s.type === "safety" && s.content.emergency.length > 0;
const hasGlance = (doc: TravelDocumentData) => Boolean(doc.trip.destinations?.length || doc.packDetails?.purpose || doc.packDetails?.practicalInfo || doc.packDetails?.facts?.length || doc.packDetails?.plannerNote || doc.trip.travellerCount);
function PackContents({ pack, hasDocuments, hasFeedback }: { pack: TravelDocumentData; hasDocuments: boolean; hasFeedback: boolean }) {
  const details = pack.packDetails, sections = pack.sections;
  const entries: { id: string; title: string; summary?: string }[] = [
    ...(details?.welcome ? [{ id: "pack-welcome", title: "Welcome" }] : []),
    ...(hasGlance(pack) ? [{ id: "pack-essentials", title: "Your trip at a glance" }] : []),
    ...(sections.some(quickItems) || details?.onArrival?.length ? [{ id: "pack-quick", title: "Quick-access details" }] : []),
    ...(sections.some(s => s.type === "itinerary") ? [{ id: "pack-days", title: "Your days at a glance" }] : []),
    ...sections.map(section => ({ id: "section-" + section.id, title: section.title, summary: section.summary })),
    ...(details?.insurance ? [{ id: "pack-insurance", title: "Travel insurance" }] : []),
    ...(hasDocuments ? [{ id: "pack-documents", title: "Documents" }] : []),
    ...(hasFeedback ? [{ id: "pack-feedback", title: "Your feedback" }] : []),
    ...(pack.closing ? [{ id: "pack-closing", title: "Personal note" }] : []),
  ];
  return <nav id="pack-contents" tabIndex={-1} className="private-pack__contents" aria-label="Travel pack contents">
    <h2>What's inside</h2>
    <div className="private-pack__contents-list">
      {entries.map((entry, index) => <button type="button" key={entry.id} onClick={() => focusTarget(entry.id)}><span className="private-pack__contents-number">{String(index + 1).padStart(2, "0")}</span><span>{entry.title}{entry.summary && <small>{entry.summary}</small>}</span><span aria-hidden="true"><IconsaxIcon name="ArrowRight4"/></span></button>)}
    </div>
  </nav>;
}
type QuickCard = { key: string; icon: IconsaxName; label: string; target?: string; body: ReactNode };
// Quick access uses the trip-at-a-glance tile language. A whole card opens its
// section; phone links inside a card stay separately tappable.
function QuickCards({ cards }: { cards: QuickCard[] }) {
  return <div className="private-pack__quick-grid">{cards.map(card => <article key={card.key} className="private-pack__quick-card" data-link={card.target ? true : undefined}>
    <span className="private-pack__icon" aria-hidden="true"><IconsaxIcon name={card.icon}/></span>
    <h3>{card.target
      ? <button type="button" onClick={() => focusTarget(card.target as string)}><span>{card.label}</span><span className="private-pack__quick-arrow" aria-hidden="true"><IconsaxIcon name="ArrowRight4"/></span></button>
      : card.label}</h3>
    <div className="private-pack__quick-body">{card.body}</div>
  </article>)}</div>;
}
function PackAtAGlance({ sections, onArrival }: { sections: TravelSection[]; onArrival?: string[] }) {
  const flights = flightsByDeparture(sections.flatMap(s => s.type === "flights" ? s.content.items : []));
  const hotels = sections.flatMap(s => s.type === "accommodation" ? s.content.items : []);
  const itineraries = sections.flatMap(s => s.type === "itinerary" ? s.content.days.map(day => ({ day, id: dayId(s.id, day.day) })) : []);
  const transfers = sections.flatMap(s => s.type === "transportation" ? s.content.items : []);
  const contacts = sections.flatMap(s => s.type === "safety" ? s.content.emergency : []);
  const target = (type: TravelSection["type"], filled: (s: TravelSection) => boolean) => {
    const found = sections.find(s => s.type === type && filled(s));
    return found ? "section-" + found.id : undefined;
  };
  const firstNight = hotels[0];
  const cards: QuickCard[] = [
    ...(flights.length ? [{ key: "flights", icon: "Airplane" as const, label: "Your flights", target: target("flights", s => s.type === "flights" && s.content.items.length > 0), body: flights.map((flight, index) => <div key={index}>
      <strong>{airport(flight.departure)} → {airport(flight.arrival)}</strong>
      <p>{flight.carrier} {flight.flightNumber} · {travelLocalDateTime(flight.departure.dateTime, flight.departure.timeZone)}</p>
      {flight.bookingReference && <p>Booking reference <strong>{flight.bookingReference}</strong></p>}
    </div>) }] : []),
    ...(hotels.length ? [{ key: "stays", icon: "Building" as const, label: "Your accommodation", target: target("accommodation", s => s.type === "accommodation" && s.content.items.length > 0), body: hotels.map((hotel, index) => <div key={index}>
      <strong>{hotel.name}</strong><p>{hotel.location}</p><p>{travelDate(hotel.checkIn)} – {travelDate(hotel.checkOut)}</p>
    </div>) }] : []),
    ...(onArrival?.length ? [{ key: "arrival", icon: "Location" as const, label: "When you land", body: <Lines items={onArrival}/> }] : []),
    ...(transfers.length ? [{ key: "transfers", icon: "Car" as const, label: "Getting around", target: target("transportation", s => s.type === "transportation" && s.content.items.length > 0), body: transfers.map((item, i) => <div key={i}><strong>{item.heading}</strong></div>) }] : []),
    ...(contacts.length ? [{ key: "contacts", icon: "Call" as const, label: "Emergency contacts", target: target("safety", s => s.type === "safety" && s.content.emergency.length > 0), body: contacts.map((item, i) => {
      const href = phoneHref(item.value);
      return <div key={i}><span>{item.label}</span>{href ? <a href={href}>{item.value}</a> : <strong>{item.value}</strong>}</div>;
    }) }] : []),
  ];
  return <>
    {cards.length > 0 && <section id="pack-quick" tabIndex={-1} className="private-proposal__section private-pack__quick" aria-label="Quick-access details">
      <h2>Quick-access details</h2>
      <QuickCards cards={cards}/>
      {firstNight && (firstNight.arrivalTransfer || firstNight.checkInTime) && <div className="private-pack__first-night"><h3>Your first night · show your driver</h3>
        <strong>{firstNight.name}</strong><p>{firstNight.location}</p>
        <Facts items={[["Check-in", firstNight.checkInTime && travelDate(firstNight.checkIn) + " from " + firstNight.checkInTime], ["Confirmation", firstNight.bookingReference], ["Phone", firstNight.phone]]}/>
        {firstNight.arrivalTransfer && <p className="private-pack__multiline">{firstNight.arrivalTransfer}</p>}
      </div>}
    </section>}
    {itineraries.length > 0 && <section id="pack-days" tabIndex={-1} className="private-proposal__section"><h2>Your days at a glance</h2><div className="private-pack__day-list">{itineraries.map(({ day, id }, index) => <button type="button" key={index} onClick={() => focusTarget(id)}>
      <span className="private-pack__day-number">Day {day.day}</span>
      {day.date && <small>{travelDate(day.date)}</small>}
      <span className="private-pack__day-title">{day.title}{day.city ? " · " + day.city : ""}</span>
    </button>)}</div></section>}
  </>;
}
function Signature({ details }: { details?: TravelDocumentData["packDetails"] }) {
  return details?.signature ? <p className="private-pack__signature">{details.signOff && <span>{details.signOff}</span>}<strong>{details.signature}</strong></p> : null;
}
function fileSummary(file: TravelDocumentFile) {
  const type = file.mimeType ? (file.mimeType === "application/pdf" ? "PDF" : "Image") : "";
  const size = typeof file.byteSize === "number" ? Math.max(1, Math.round(file.byteSize / 1024)) + " KB" : "";
  return [type, size].filter(Boolean).join(" · ");
}

export function TravelDocumentView({ kind, document: doc, renderPhotos, preparedFor, documents = [], renderDocumentAction, expiresAt, updatedAt, actions, feedback, children }: ViewProps) {
  const isPack = kind === "pack";
  const details = doc.packDetails;
  const accessUntil = isPack && expiresAt ? travelAccessUntil(expiresAt) : "";
  return <TWETravelDocument as="div" className={"private-proposal__document" + (isPack ? " private-pack__document" : "")} kind={kind} layout={doc.cover.layout || "editorial"}>
    {actions && <div className="twe-document-actions">{actions}</div>}
    {isPack
      ? <PackCover pack={doc} preparedFor={preparedFor} renderPhotos={renderPhotos}/>
      : <section className="private-proposal__cover" data-layout={doc.cover.layout || "editorial"}><p className="private-proposal__eyebrow">Your group proposal</p><h1>{doc.cover.headline}</h1>{doc.cover.subheading && <p>{doc.cover.subheading}</p>}<p>{doc.trip.destination} · {travelDate(doc.trip.startDate)} — {travelDate(doc.trip.endDate)}</p>{doc.trip.destinations?.length ? <p>{doc.trip.destinations.join(" · ")}</p> : null}</section>}
    {isPack && <>
      <PackContents pack={doc} hasDocuments={documents.length > 0} hasFeedback={Boolean(feedback)}/>
      {details?.welcome && <TWETravelDocumentSection id="pack-welcome" tabIndex={-1} className="private-proposal__section" title={<>Welcome{preparedFor ? ", " + preparedFor : ""}</>}><p className="private-pack__personal-note">{details.welcome}</p><Signature details={details}/></TWETravelDocumentSection>}
      {hasGlance(doc) && <TWETravelDocumentSection id="pack-essentials" tabIndex={-1} className="private-proposal__section" title="Your trip at a glance">
        <Facts className="private-pack__fact-grid" items={[travelDestinations(doc.trip), ["Dates", travelDate(doc.trip.startDate) + " – " + travelDate(doc.trip.endDate)],
          ["Nights", String(travelNights(doc.trip.startDate, doc.trip.endDate))], ["Travellers", doc.trip.travellerCount ? String(doc.trip.travellerCount) : ""], ["Trip purpose", details?.purpose]]}/>
        {details?.facts?.length ? <FactGrid items={details.facts}/> : null}
        {details?.practicalInfo && <p className="private-pack__multiline">{details.practicalInfo}</p>}
        {details?.plannerNote && <aside className="private-pack__planner-note"><h3>A note from your planner</h3><p className="private-pack__multiline">{details.plannerNote}</p></aside>}
      </TWETravelDocumentSection>}
      <PackAtAGlance sections={doc.sections} onArrival={details?.onArrival}/>
    </>}
    <DocumentCurrency.Provider value={doc.trip.currency}>{doc.sections.map(section => <DocumentSection key={section.id} section={section} isPack={isPack} renderPhotos={renderPhotos}/>)}</DocumentCurrency.Provider>
    {isPack && details?.insurance && <TWETravelDocumentSection id="pack-insurance" tabIndex={-1} className="private-proposal__section" title="Travel insurance"><p className="private-pack__multiline">{details.insurance}</p></TWETravelDocumentSection>}
    {isPack && documents.length > 0 && <TWETravelDocumentSection id="pack-documents" tabIndex={-1} className="private-proposal__section" title="Documents"><div className="private-pack__document-list">{documents.map(file => <article key={file.id}>
      <div><strong>{file.label}</strong>{file.description && <p>{file.description}</p>}{fileSummary(file) && <small>{fileSummary(file)}</small>}</div>
      {renderDocumentAction?.(file)}
    </article>)}</div></TWETravelDocumentSection>}
    {isPack && feedback && <TWETravelDocumentSection id="pack-feedback" tabIndex={-1} className="private-proposal__section private-pack__feedback" title="Your feedback">{feedback}</TWETravelDocumentSection>}
    {doc.closing && <section id={isPack ? "pack-closing" : undefined} tabIndex={isPack ? -1 : undefined} className={isPack ? "private-pack__closing" : "private-proposal__section private-proposal__closing"}>
      <h2>{doc.closing.heading}</h2>
      <p className={isPack ? "private-pack__personal-note" : undefined}>{doc.closing.message}</p>
      {isPack && <Signature details={details}/>}
      {isPack && doc.closing.photo && renderPhotos([doc.closing.photo])}
    </section>}
    {isPack && <button type="button" className="private-pack__back-contents" onClick={() => focusTarget("pack-contents")}>Back to contents</button>}
    {accessUntil && <p className="private-proposal__hint">Available through {accessUntil} (Ghana time).</p>}
    {updatedAt && <p className="private-proposal__hint">Last updated {travelUpdatedDate(updatedAt)}.</p>}
    {children}
  </TWETravelDocument>;
}
