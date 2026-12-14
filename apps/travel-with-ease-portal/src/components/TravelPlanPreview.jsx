import { formatTravelPlanDate, formatTravelPlanMoney } from "../lib/travelPlanDraft.js";

const textFor = item => item.text || item.summary || item.description || "";

function Overview({ section }) {
  return <><p className="travel-plan-preview__lede">{section.content.summary}</p>{section.content.highlights.length > 0 && <ul>{section.content.highlights.map(item => <li key={item}>{item}</li>)}</ul>}</>;
}

function Itinerary({ section }) {
  return <ol className="travel-plan-preview__timeline">{section.content.days.map(day => <li key={day.id}>
    <span>{day.day}</span><div><h4>{day.title}</h4><small>{formatTravelPlanDate(day.date)}</small>{day.summary && <p>{day.summary}</p>}{day.experiences?.map(experience => <div key={experience.id}><h5>{experience.heading}</h5>{experience.text && <p>{experience.text}</p>}</div>)}</div>
  </li>)}</ol>;
}

function draftTotal(lines) {
  const total = lines.reduce((sum, line) => sum + line.amountMinor * line.quantity, 0);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function Budget({ section, currency }) {
  return <div className="travel-plan-preview__pricing">{section.content.options.map(option => <article key={option.id} data-recommended={option.recommended || undefined}>
    <div><h4>{option.name}</h4>{option.recommended && <small>Recommended</small>}</div>
    <strong>{draftTotal(option.lines) === null ? "Check pricing" : formatTravelPlanMoney(draftTotal(option.lines), section.content.currency || currency)}</strong>
    {option.description && <p>{option.description}</p>}
  </article>)}</div>;
}

function Checklist({ section }) {
  const groups = section.content.groups || [];
  return <div className="travel-plan-preview__checks">{groups.map(group => <div key={group.id}><h4>{group.title}</h4><ul>{group.items.map(item => <li key={item.id}>{item.label}</li>)}</ul></div>)}</div>;
}

function FlightDetails({ item }) {
  return <><p>{item.departure.location} – {item.arrival.location}</p><p>{item.departure.dateTime.replace("T", " ")} – {item.arrival.dateTime.replace("T", " ")}</p>{item.flightNumber && <p>Flight {item.flightNumber}</p>}{item.cabin && <p>{item.cabin}</p>}{item.bookingReference && <p>Booking reference: {item.bookingReference}</p>}{item.notes && <p>{item.notes}</p>}</>;
}

function AccommodationDetails({ item }) {
  return <><p>{item.location}</p><p>{formatTravelPlanDate(item.checkIn)} – {formatTravelPlanDate(item.checkOut)}</p>{item.room && <p>{item.room}</p>}{item.bookingReference && <p>Booking reference: {item.bookingReference}</p>}{item.notes && <p>{item.notes}</p>}</>;
}

function Collection({ section }) {
  const items = section.content.items || [];
  if (!items.length) return <p className="travel-plan-preview__empty">Details will appear here when added.</p>;
  return <div className="travel-plan-preview__features">{items.map(item => <article key={item.id}><h4>{item.heading || item.name || item.label || item.carrier || "Trip detail"}</h4>{section.type === "flights" ? <FlightDetails item={item}/> : section.type === "accommodation" ? <AccommodationDetails item={item}/> : textFor(item) && <p>{textFor(item)}</p>}</article>)}</div>;
}

function SectionContent({ section, currency }) {
  if (section.type === "overview") return <Overview section={section}/>;
  if (section.type === "itinerary") return <Itinerary section={section}/>;
  if (section.type === "budget") return <Budget section={section} currency={currency}/>;
  if (["requirements", "packing"].includes(section.type)) return <Checklist section={section}/>;
  if (section.type === "inclusions") return <div className="travel-plan-preview__inclusions"><div><h4>Included</h4><ul>{section.content.included.map(item => <li key={item}>{item}</li>)}</ul></div><div><h4>Not included</h4><ul>{section.content.excluded.map(item => <li key={item}>{item}</li>)}</ul></div></div>;
  if (section.type === "safety") return <><div className="travel-plan-preview__features">{section.content.emergency.map(item => <article key={item.id}><h4>{item.label}</h4><p>{item.value}</p></article>)}</div><ul>{section.content.guidance.map(item => <li key={item}>{item}</li>)}</ul></>;
  return <Collection section={section}/>;
}

export default function TravelPlanPreview({ body, compact = false }) {
  return <article className={`travel-plan-preview${compact ? " travel-plan-preview--compact" : ""}`} data-cover-layout={body.cover.layout}>
    <header className="travel-plan-preview__cover">
      <p>{body.trip.destination}</p>
      <h2>{body.cover.headline}</h2>
      {body.cover.subheading && <p>{body.cover.subheading}</p>}
      <dl><div><dt>Trip</dt><dd>{formatTravelPlanDate(body.trip.startDate)} – {formatTravelPlanDate(body.trip.endDate)}</dd></div><div><dt>Prepared for</dt><dd>{body.trip.travellerLabel || "Traveller"}</dd></div></dl>
    </header>
    <div className="travel-plan-preview__contents">
      {body.sections.filter(section => section.visible).map(section => <section key={section.id} data-layout={section.layout}>
        <p className="travel-plan-preview__eyebrow">{section.type.replaceAll("_", " ")}</p><h3>{section.title}</h3>
        <SectionContent section={section} currency={body.trip.currency}/>
      </section>)}
      {body.closing.visible && <section className="travel-plan-preview__closing"><h3>{body.closing.heading}</h3><p>{body.closing.message}</p>{body.closing.action !== "none" && <span>{body.closing.actionLabel || "Continue"}</span>}</section>}
    </div>
  </article>;
}
