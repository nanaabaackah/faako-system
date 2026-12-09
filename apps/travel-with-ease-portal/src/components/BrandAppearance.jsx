import { useState } from "react";
import { SelectField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import "../styles/brand-appearance.css";
import MediaLibrary from "./MediaLibrary.jsx";
import { logoPlacementWidths, logoPlacementWidth } from "../../../travel-with-ease-api/src/content/placement-catalogue.js";

const slots = [
  ["headerLogoId", "Header logo"],
  ["scrolledLogoId", "Scrolled header mark"],
  ["footerLogoId", "Footer logo"],
  ["faviconId", "Browser icon", "Small browser tab icon; a square image works best"],
  ["socialImageId", "Default social image", "Used for link previews when an article has no own image"],
];
const defaults = {
  headingFont: "poiret-one",
  bodyFont: "quicksand",
  headerLogoId: null,
  scrolledLogoId: null,
  footerLogoId: null,
  faviconId: null,
  socialImageId: null,
};
export default function BrandAppearance({ branding, change, api, session, disabled = false, assetKeys = null, showFonts = true }) {
  const [picker, setPicker] = useState("");
  const value = { ...defaults, ...branding };
  const update = (key, next) => change("branding", { ...value, [key]: next });
  const canSize = session.user.role === "platform_admin";
  const updateWidth = (slot, device, width) => update("logoWidths", {
    ...value.logoWidths, [slot]: { ...value.logoWidths?.[slot], [device]: width },
  });
  return (
    <section className="workspace-panel brand-appearance" aria-label="Brand and appearance">
      <h3>Brand and appearance</h3>
      {showFonts && <div className="brand-appearance__fonts">
        <SelectField label="Heading font" value={value.headingFont}
          disabled={disabled}
          onChange={event => update("headingFont", event.target.value)}
          options={[
            { value: "poiret-one", label: "Poiret One — approved TWE heading" },
            { value: "quicksand", label: "Quicksand" },
            { value: "inter", label: "Inter" },
            { value: "outfit", label: "Outfit" },
          ]}/>
        <SelectField label="Body font" value={value.bodyFont}
          disabled={disabled}
          onChange={event => update("bodyFont", event.target.value)}
          options={[
            { value: "quicksand", label: "Quicksand — approved TWE body" },
            { value: "inter", label: "Inter" },
            { value: "outfit", label: "Outfit" },
          ]}/>
      </div>}
      <div className="brand-appearance__assets">
        {slots.filter(([key]) => !assetKeys || assetKeys.includes(key)).map(([key, label, hint]) => (
          <div className="brand-appearance__asset" key={key}>
            <div>
              <strong>{label}</strong>
              {hint && <p>{hint}</p>}
              <span>{value[key] ? "Custom asset" : "Default asset"}</span>
            </div>
            <div className="editor-actions">
              <Button type="button" icon="media" disabled={disabled} onClick={() => setPicker(key)}>
                {`${value[key] ? "Change" : "Choose"} ${["headerLogoId", "scrolledLogoId", "footerLogoId"].includes(key) ? "logo" : "image"}`}
              </Button>
              {value[key] && <Button type="button" icon="refresh" disabled={disabled}
                onClick={() => update(key, null)}>Use default</Button>}
            </div>
            {canSize && logoPlacementWidths[key] && <div className="brand-appearance__sizes">
              {["desktop","mobile"].map(device => <label key={device}>
                <span>{device === "desktop" ? "Desktop" : "Mobile"} width · {logoPlacementWidth(value,key,device)}px</span>
                <input type="range" min={logoPlacementWidths[key].min} max={logoPlacementWidths[key][device]} step="1"
                  value={logoPlacementWidth(value,key,device)} disabled={disabled}
                  onChange={event => updateWidth(key,device,Number(event.target.value))}/>
              </label>)}
              <Button type="button" icon="refresh" disabled={disabled || ["desktop","mobile"].every(device => logoPlacementWidth(value,key,device) === logoPlacementWidths[key][device])}
                onClick={() => { const widths={...value.logoWidths}; delete widths[key]; update("logoWidths", widths); }}>Reset size</Button>
            </div>}
          </div>
        ))}
      </div>
      <Button type="button" icon="media" disabled={disabled} onClick={() => setPicker("library")}>
        Open asset library
      </Button>
      {picker && <div className="brand-appearance__picker">
        <div className="editor-actions">
          <h4>{picker === "library" ? "Asset library" : "Choose " + slots.find(slot => slot[0] === picker)?.[1]}</h4>
          <Button type="button" icon="close" onClick={() => setPicker("")}>Close</Button>
        </div>
        <MediaLibrary api={api} session={session}
          logoMode={["headerLogoId", "scrolledLogoId", "footerLogoId"].includes(picker)}
          onSelect={picker === "library" ? undefined : item => {
          update(picker, item.id);
          setPicker("");
        }}/>
      </div>}
    </section>
  );
}
