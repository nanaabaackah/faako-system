import { useEffect, useMemo, useState } from "react";
import { ComboboxField, TextField } from "@faako/ui";
import { setPlaceTime, setPlaceTimeZone, wallTime } from "@faako/validation";
import { loadAirports, searchAirports } from "../lib/airports.js";
import { chooseAirport, typeAirport, zoneHint } from "../lib/flightPlace.js";
import TimeZoneField from "./TimeZoneField.jsx";

const shown = place => place.code && place.location ? `${place.location} (${place.code})` : place.location;

// Airport, local time and time zone for one end of a flight.
export default function FlightPlaceFields({ side, place, onChange }) {
  const [airports, setAirports] = useState([]);
  const [status, setStatus] = useState("idle");
  const [query, setQuery] = useState(shown(place));
  const saved = shown(place);
  useEffect(() => setQuery(saved), [saved]);
  const load = () => {
    if (status === "loading" || status === "ready") return;
    setStatus("loading");
    loadAirports().then(list => { setAirports(list); setStatus("ready"); }, () => setStatus("error"));
  };
  const typed = query !== saved;
  const options = useMemo(() => searchAirports(airports, typed ? query : place.code || query).map(airport => ({ value: airport.code, label: airport.label, description: airport.countryName, data: airport })), [airports, query, typed, place.code]);
  const keep = value => {
    const text = value.trim().slice(0, 160);
    const exact = /^[a-z]{3}$/i.test(text) && airports.find(airport => airport.code === text.toUpperCase());
    if (!typed || !text) { setQuery(saved); return; }
    const next = exact ? chooseAirport(airports, place, exact) : typeAirport(airports, place, text);
    // Set here too: retyping the saved airport's code leaves `saved` unchanged.
    setQuery(shown(next));
    onChange(next);
  };
  const leave = event => { if (!event.currentTarget.contains(event.relatedTarget)) keep(query); };
  return <>
    <div onFocus={load} onBlur={leave}>
      <ComboboxField label={`${side} airport`} required value={query} options={options} loading={status === "loading"} placeholder="City, airport or code"
        emptyMessage={status === "error" ? "The airport list could not be loaded. You can still type the airport." : query.trim() ? "No matching airports." : "Search by city, airport, country or code."}
        createLabel={value => `Use “${value}”`} onInputChange={setQuery} onCreate={typed ? keep : undefined}
        onSelect={option => { setQuery(option.label); onChange(chooseAirport(airports, place, option.data)); }}/>
    </div>
    <TextField label={`${side} time`} type="datetime-local" required value={wallTime(place.dateTime)} onChange={event => onChange(setPlaceTime(place, event.target.value))}/>
    <TimeZoneField label={`${side} time zone`} value={place.timeZone} at={place.dateTime} hint={zoneHint(airports, place)} onChange={timeZone => onChange(setPlaceTimeZone(place, timeZone))}/>
  </>;
}
