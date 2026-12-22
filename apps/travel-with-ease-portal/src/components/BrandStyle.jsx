import { useState } from "react";
import { ERPConfirmDialog, SelectField, TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import NavigationIcon from "./NavigationIcon.jsx";
import {
  brandColorDefaults, brandColorLabels, brandColors, brandContrastChecks, buttonRadius,
  buttonRadiusRange, buttonShapeLabels, isHexColor,
} from "../../../travel-with-ease-api/src/content/brand.js";

const without = (record, key) => {
  const next = { ...record };
  delete next[key];
  return next;
};

// Website colours and buttons. Defaults are the approved TWE identity; an
// unset value keeps the default, so resetting simply removes the override.
export default function BrandStyle({ branding, onChange, disabled, superadmin }) {
  const [typed, setTyped] = useState({});
  const [confirmRestore, setConfirmRestore] = useState(false);
  const colors = brandColors(branding);
  const checks = brandContrastChecks(branding);
  const setColor = (key, value) => {
    const overrides = value.toLowerCase() === brandColorDefaults[key] ? without(branding.colors || {}, key) : { ...branding.colors, [key]: value.toLowerCase() };
    onChange(Object.keys(overrides).length ? { ...branding, colors: overrides } : without(branding, "colors"));
  };
  const resetColor = key => {
    setTyped(current => without(current, key));
    const overrides = without(branding.colors || {}, key);
    onChange(Object.keys(overrides).length ? { ...branding, colors: overrides } : without(branding, "colors"));
  };
  // Logos and fonts stay as they are; exact radius and logo sizes are
  // Superadmin settings, so only a Superadmin restore clears them.
  const restore = () => {
    let next = without(without(branding, "colors"), "buttonShape");
    if (superadmin) next = without(next, "buttonRadius");
    setTyped({});
    onChange(next);
    setConfirmRestore(false);
  };
  const radius = buttonRadius(branding);
  const customised = Boolean(branding.colors || branding.buttonShape || (superadmin && branding.buttonRadius !== undefined));
  return <div className="brand-style">
    <div className="brand-style__heading"><h4>Colours</h4>
      {customised && <Button type="button" icon="refresh" disabled={disabled} onClick={() => setConfirmRestore(true)}>Restore original brand</Button>}
    </div>
    <div className="brand-style__colors">
      {Object.keys(brandColorDefaults).map(key => <div className="brand-style__color" key={key}>
        <TextField label={brandColorLabels[key]} value={typed[key] ?? colors[key]} maxLength={7} disabled={disabled} fieldClassName="brand-style__hex"
          aria-label={brandColorLabels[key] + " HEX"}
          error={typed[key] !== undefined && !isHexColor(typed[key]) ? "Use six digits, e.g. #010c33" : undefined}
          prefix={<span className="brand-style__swatch" style={{ background: colors[key] }}>
            <input type="color" aria-label={brandColorLabels[key] + " picker"} value={colors[key]} disabled={disabled}
              onChange={event => { setTyped(current => without(current, key)); setColor(key, event.target.value); }}/>
          </span>}
          onChange={event => {
            const value = event.target.value.trim();
            setTyped(current => ({ ...current, [key]: value }));
            if (isHexColor(value)) setColor(key, value);
          }}/>
        {branding.colors?.[key] && <Button type="button" icon="refresh" disabled={disabled} onClick={() => resetColor(key)}>Use default</Button>}
      </div>)}
    </div>
    <ul className="brand-style__checks" aria-label="Contrast checks">
      {checks.map(check => <li key={check.key} data-passes={check.passes}>
        <NavigationIcon name={check.passes ? "check" : "close"}/>
        <span>{check.label}</span>
        <strong>{check.ratio}:1</strong>
        <small>{check.passes ? "Passes" : `Needs ${check.minimum}:1`}</small>
      </li>)}
    </ul>
    <h4>Buttons</h4>
    <div className="brand-appearance__fonts">
      <SelectField label="Button shape" value={branding.buttonShape || "rounded"} disabled={disabled || (branding.buttonRadius !== undefined)}
        onChange={event => onChange(event.target.value === "rounded" ? without(branding, "buttonShape") : { ...branding, buttonShape: event.target.value })}
        options={Object.entries(buttonShapeLabels).map(([value, label]) => ({ value, label }))}/>
      {superadmin && <TextField label="Exact corner radius (px)" type="number" min={buttonRadiusRange.min} max={buttonRadiusRange.max} step="1" disabled={disabled}
        value={branding.buttonRadius ?? ""} onChange={event => {
          if (event.target.value === "") { onChange(without(branding, "buttonRadius")); return; }
          const next = Number(event.target.value);
          if (Number.isInteger(next) && next >= buttonRadiusRange.min && next <= buttonRadiusRange.max) onChange({ ...branding, buttonRadius: next });
        }}/>}
    </div>
    <div className="brand-style__sample" aria-label="Brand sample" style={{ background: colors.background, color: colors.text }}>
      <span className="brand-style__sample-rule" style={{ background: colors.accent }}/>
      <strong style={{ color: colors.primary }}>Plan your next journey</strong>
      <p>Thoughtful itineraries, bookings and travel support.</p>
      <span className="brand-style__sample-button" style={{ background: colors.primary, borderRadius: Math.min(radius, 999) + "px" }}>Plan my trip</span>
    </div>
    <ERPConfirmDialog open={confirmRestore} title="Restore the original brand?" message="Colours and button settings return to the TWE defaults in this draft. Logos and fonts are unchanged."
      confirmLabel="Restore" onCancel={() => setConfirmRestore(false)} onConfirm={restore}/>
  </div>;
}
