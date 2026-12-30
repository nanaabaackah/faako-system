import { useEffect, useState } from "react";
import { AnimatedLoadingState, ERPModal, InlineNotice } from "@faako/ui";
import Button from "./ActionButton.jsx";
import "../styles/conversion-summary.css";

const List = ({ title, items }) => items.length > 0 && <section className="conversion-summary__group">
  <h4>{title}</h4>
  <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
</section>;

// What creating the Travel Pack carries over, leaves out and still needs,
// read from the API so it matches exactly what conversion does.
export default function ConversionSummary({ api, reference, open, converting, onCancel, onConfirm }) {
  const [state, setState] = useState({ loading: true, error: "", summary: null });
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setState({ loading: true, error: "", summary: null });
    api.get(`/api/agent/travel-plans/${reference}/conversion`, { responseMode: "data" })
      .then(summary => { if (active) setState({ loading: false, error: "", summary }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message, summary: null }); });
    return () => { active = false; };
  }, [api, reference, open]);
  const { loading, error, summary } = state;
  return <ERPModal open={open} title="Create travel pack" onClose={() => !converting && onCancel()} closeDisabled={converting} size="md"
    footer={<><Button type="button" variant="ghost" icon={null} disabled={converting} onClick={onCancel}>Cancel</Button>
      <Button type="button" variant="primary" disabled={loading || Boolean(error)} loading={converting} loadingLabel="Creating…" onClick={onConfirm}>Create travel pack</Button></>}>
    {loading ? <AnimatedLoadingState layout="detail" count={3} title="Checking the accepted proposal" message={null}/>
      : error ? <InlineNotice tone="danger" title="Summary unavailable" message={error}/>
      : <div className="conversion-summary">
        <List title="Travellers" items={summary.carried.travellers}/>
        <List title="Pricing" items={summary.carried.options}/>
        <List title="Sections" items={summary.carried.sections}/>
        <List title="Left out" items={summary.excluded.options.map(name => `${name} (not chosen)`)}/>
        <List title="Kept hidden" items={summary.excluded.hiddenSections}/>
        <List title="Still needed before sending" items={summary.outstanding.map(item => item.label)}/>
      </div>}
  </ERPModal>;
}
