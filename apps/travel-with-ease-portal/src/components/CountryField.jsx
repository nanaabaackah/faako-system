import { useEffect, useMemo, useState } from "react";
import { ComboboxField } from "@faako/ui";
import { countries, countryName } from "@faako/validation";
import { searchCountries } from "../lib/countries.js";

// Searchable country. Leaving an unfinished search restores the saved country.
export default function CountryField({ label = "Country", value = "", exclude = [], required, placeholder = "Search countries", onChange }) {
  const saved = countryName(value) || "";
  const [query, setQuery] = useState(saved);
  useEffect(() => setQuery(saved), [saved]);
  const options = useMemo(() => {
    const open = countries.filter(country => country.code === value || !exclude.includes(country.code));
    return searchCountries(open, query === saved ? "" : query).map(country => ({ value: country.code, label: country.name }));
  }, [query, saved, value, exclude]);
  const leave = event => { if (!event.currentTarget.contains(event.relatedTarget)) setQuery(saved); };
  return <div onBlur={leave}>
    <ComboboxField label={label} required={required} value={query} options={options} placeholder={placeholder} emptyMessage="No matching countries."
      onInputChange={setQuery} onSelect={option => { setQuery(value ? option.label : ""); onChange(option.value); }}/>
  </div>;
}
