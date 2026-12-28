import { useEffect, useMemo, useState } from "react";
import { ComboboxField } from "@faako/ui";
import { chooseAirline, loadAirlines, searchAirlines, shownAirline, typeAirline } from "../lib/airlines.js";

// Searchable airline for a flight. Any airline not on the list can be typed.
export default function AirlineField({ flight, onChange }) {
  const [airlines, setAirlines] = useState([]);
  const [status, setStatus] = useState("idle");
  const saved = shownAirline(flight);
  const [query, setQuery] = useState(saved);
  useEffect(() => setQuery(saved), [saved]);
  const load = () => {
    if (status === "loading" || status === "ready") return;
    setStatus("loading");
    loadAirlines().then(list => { setAirlines(list); setStatus("ready"); }, () => setStatus("error"));
  };
  const typed = query !== saved;
  const options = useMemo(() => searchAirlines(airlines, typed ? query : flight.carrierCode || query)
    .map(airline => ({ value: `${airline.code}|${airline.name}`, label: airline.label, description: airline.countryName, data: airline })), [airlines, query, typed, flight.carrierCode]);
  const keep = value => {
    const text = value.trim();
    if (!typed || !text) { setQuery(saved); return; }
    const next = typeAirline(airlines, flight, text);
    // Set here too: retyping the saved airline leaves `saved` unchanged.
    setQuery(shownAirline(next));
    onChange(next);
  };
  const leave = event => { if (!event.currentTarget.contains(event.relatedTarget)) keep(query); };
  return <div onFocus={load} onBlur={leave}>
    <ComboboxField label="Airline" required value={query} options={options} loading={status === "loading"} placeholder="Airline name or code"
      emptyMessage={status === "error" ? "The airline list could not be loaded. You can still type the airline." : query.trim() ? "No matching airlines. You can use what you typed." : "Search by airline name, code or country."}
      createLabel={value => `Use “${value}”`} onInputChange={setQuery} onCreate={typed ? keep : undefined}
      onSelect={option => { setQuery(option.label); onChange(chooseAirline(flight, option.data)); }}/>
  </div>;
}
