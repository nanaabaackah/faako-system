import { useEffect, useMemo, useRef, useState } from "react";
import { ComboboxField } from "@faako/ui";
import { formatOffset, isTimeZone, timeZoneOffset } from "@faako/validation";

const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
const display = zone => (zone || "").replaceAll("_", " ");
const plain = value => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[_/,]+/g, " ").trim().toLowerCase();

// Searchable IANA time zone. The offset shown is the one on the entered date.
export default function TimeZoneField({ label, value, at, hint, onChange }) {
  const [query, setQuery] = useState(display(value));
  const settle = useRef(undefined);
  // A new zone also cancels a pending restore of the previous one.
  useEffect(() => { clearTimeout(settle.current); setQuery(display(value)); }, [value]);
  useEffect(() => () => clearTimeout(settle.current), []);
  const options = useMemo(() => {
    const words = query === display(value) ? [] : plain(query).split(/\s+/).filter(Boolean);
    const instant = Number.isFinite(Date.parse(at)) ? Date.parse(at) : Date.now();
    return zones.filter(zone => words.every(word => plain(zone).includes(word))).slice(0, 60).map(zone => {
      const offset = formatOffset(timeZoneOffset(instant, zone));
      return { value: zone, label: display(zone), description: offset === "Z" ? "UTC" : "UTC" + offset };
    });
  }, [query, value, at]);
  const type = next => {
    setQuery(next);
    if (!next.trim()) { onChange(undefined); return; }
    const exact = next.trim().replaceAll(" ", "_");
    if (exact.includes("/") && isTimeZone(exact) && zones.includes(exact)) onChange(exact);
  };
  // Leaving the field with an unfinished search restores the saved zone. The
  // short wait lets a click on an option land first.
  const leave = event => {
    clearTimeout(settle.current);
    if (!event.currentTarget.contains(event.relatedTarget)) settle.current = setTimeout(() => setQuery(display(value)), 200);
  };
  return <div className="twe-time-zone-field" onBlur={leave} onFocus={() => clearTimeout(settle.current)}>
    <ComboboxField label={label} hint={hint} value={query} options={options} placeholder="Search city or region" emptyMessage="No matching time zones."
      onInputChange={type} onSelect={option => { clearTimeout(settle.current); setQuery(option.label); onChange(option.value); }}/>
  </div>;
}
