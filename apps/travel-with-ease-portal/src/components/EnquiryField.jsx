import { useEffect, useState } from "react";
import { ComboboxField } from "@faako/ui";
import { staffDate } from "../lib/staffDates.js";

const describe = item => [item.package || item.service, item.created_at && staffDate(item.created_at)].filter(Boolean).join(" · ");

// Searches current enquiries, optionally for one service; the newest appear
// before anything is typed.
export default function EnquiryField({ api, selected, hint, error, onSelect, service = "" }) {
  const saved = selected?.name || "";
  const [query, setQuery] = useState(saved);
  const [result, setResult] = useState({ items: [], loading: true, failed: false });
  useEffect(() => setQuery(saved), [saved, selected?.id]);
  const search = query === saved ? "" : query.trim();
  useEffect(() => {
    let active = true;
    setResult(current => ({ ...current, loading: true }));
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ ...(service ? { service } : {}), ...(search ? { search } : {}) }).toString();
      api.get(`/api/agent/inquiries${params ? "?" + params : ""}`, { responseMode: "data" })
        .then(data => { if (active) setResult({ items: data.items || [], loading: false, failed: false }); })
        .catch(() => { if (active) setResult({ items: [], loading: false, failed: true }); });
    }, search ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [api, search, service]);
  const leave = event => { if (!event.currentTarget.contains(event.relatedTarget)) setQuery(saved); };
  return <div onBlur={leave}>
    <ComboboxField label="Enquiry" required value={query} loading={result.loading} hint={hint}
      error={error || (result.failed ? "Enquiries could not load. Type to try again." : undefined)}
      placeholder="Search by traveller, email or destination" emptyMessage={service === "group" ? "No matching group trip enquiries." : "No matching enquiries."}
      options={result.items.map(item => ({ value: item.id, label: item.contact.name || "Traveller", description: describe(item), data: item }))}
      onInputChange={setQuery} onSelect={option => { setQuery(option.label); onSelect(option.value); }}/>
  </div>;
}
