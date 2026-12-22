import { useState } from "react";
import { SelectField, TextField } from "@faako/ui";
import Button from "./ActionButton.jsx";
import "../styles/brand-appearance.css";
import MediaLibrary, { AssetThumbnail } from "./MediaLibrary.jsx";
import BrandStyle from "./BrandStyle.jsx";

const slots = [
  ["headerLogoId", "Header logo"],
  ["scrolledLogoId", "Scrolled header mark"],
  ["footerLogoId", "Footer logo"],
  ["faviconId", "Browser icon", "Small browser tab icon; a square image works best"],
  ["socialImageId", "Default social image", "Used for link previews when an article has no own image"],
];
const placementSizes = {
  headerLogoId: [["headerDesktop", "Desktop width", 160, 60, 180], ["headerMobile", "Mobile width", 116, 60, 160]],
  scrolledLogoId: [["scrolledDesktop", "Desktop size", 48, 24, 52], ["scrolledMobile", "Mobile size", 44, 24, 48]],
  footerLogoId: [["footerDesktop", "Desktop width", 190, 80, 240], ["footerMobile", "Mobile width", 190, 80, 240]],
};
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
  const update = (key, next) => change("branding", { ...value, [key]: next, ...(key === "footerLogoId" ? { footerLogoSet: true } : {}) });
  const canResize = session.user.role === "platform_admin";
  return (
    <section className="workspace-panel brand-appearance" aria-label="Brand assets">
      <h3>Brand assets</h3>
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
      {showFonts && <BrandStyle branding={branding || {}} disabled={disabled} superadmin={canResize} onChange={next => change("branding", next)}/>}
      <div className="brand-appearance__assets">
        {slots.filter(([key]) => !assetKeys || assetKeys.includes(key)).map(([key, label, hint]) => (
          <div className="brand-appearance__asset" key={key}>
            <div>
              <strong>{label}</strong>
              {hint && <p>{hint}</p>}
              <span>{value[key] ? "Custom asset" : "Default asset"}</span>
              {value[key] && <AssetThumbnail api={api} id={value[key]} configured logo/>}
            </div>
            <div className="editor-actions">
              <Button type="button" icon="media" disabled={disabled} onClick={() => setPicker(key)}>
                {`${value[key] ? "Change" : "Choose"} ${["headerLogoId", "scrolledLogoId", "footerLogoId"].includes(key) ? "logo" : "image"}`}
              </Button>
              {value[key] && <Button type="button" icon="refresh" disabled={disabled}
                onClick={() => update(key, null)}>Use default</Button>}
            </div>
            {canResize && placementSizes[key] && <div className="brand-appearance__fonts brand-appearance__placement">
              {placementSizes[key].map(([sizeKey, sizeLabel, fallback, min, max]) => <TextField key={sizeKey} label={label + " " + sizeLabel.toLowerCase() + " (px)"} type="number" min={min} max={max} step="1"
                value={value.logoSizes?.[sizeKey] ?? fallback} disabled={disabled} onChange={event => {
                  const next = Number(event.target.value);
                  if (Number.isInteger(next) && next >= min && next <= max) update("logoSizes", { ...value.logoSizes, [sizeKey]: next });
                }}/>)}
              <Button type="button" icon="refresh" disabled={disabled} onClick={() => {
                const next = { ...value.logoSizes };
                for (const [sizeKey] of placementSizes[key]) delete next[sizeKey];
                update("logoSizes", next);
              }}>Reset placement size</Button>
            </div>}
          </div>
        ))}
      </div>
      <Button type="button" icon="media" disabled={disabled} onClick={() => setPicker("library")}>
        Open asset library
      </Button>
      {picker && <MediaLibrary key={picker} api={api} session={session} assetKind="brand"
        logoMode modalTitle={picker === "library" ? "Asset library" : "Choose " + slots.find(slot => slot[0] === picker)?.[1].toLowerCase()}
        onClose={() => setPicker("")}
        onSelect={picker === "library" ? undefined : item => {
          update(picker, item.id);
          setPicker("");
        }}/>}

    </section>
  );
}
