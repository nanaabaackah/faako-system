import { TextField } from "@faako/ui";
import { countryName } from "@faako/validation";
import Button from "./ActionButton.jsx";
import CountryField from "./CountryField.jsx";

const MAXIMUM = 20;

// Ordered stops. A stop always has a country, so an unfinished one is never saved.
export default function DestinationsField({ values = [], onChange }) {
  const set = next => onChange(next.length ? next : undefined);
  const move = (index, offset) => { const next = [...values]; next.splice(index + offset, 0, ...next.splice(index, 1)); set(next); };
  const rename = (index, place) => set(values.map((item, current) => {
    if (current !== index) return item;
    return place ? { ...item, place } : { countryCode: item.countryCode };
  }));
  return <div className="travel-plan-field-list travel-plan-destinations">
    <div className="travel-plan-field-list__heading"><h4>Destinations</h4></div>
    {values.map((item, index) => {
      const name = countryName(item.countryCode);
      return <div className="travel-plan-destination" key={`${index}-${item.countryCode}-${values.length}`}>
        <TextField label={`City or area in ${name}`} maxLength={120} value={item.place || ""} onChange={event => rename(index, event.target.value)}/>
        <div className="travel-plan-destination__actions">
          {values.length > 1 && <>
            <Button type="button" variant="ghost" icon="up" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => move(index, -1)}>Move up</Button>
            <Button type="button" variant="ghost" icon="down" aria-label={`Move ${name} down`} disabled={index === values.length - 1} onClick={() => move(index, 1)}>Move down</Button>
          </>}
          <Button type="button" variant="danger" icon="close" aria-label={`Remove ${name}`} onClick={() => set(values.filter((_, current) => current !== index))}>Remove</Button>
        </div>
      </div>;
    })}
    {values.length < MAXIMUM && <CountryField label="Add a country" onChange={countryCode => set([...values, { countryCode }])}/>}
  </div>;
}
