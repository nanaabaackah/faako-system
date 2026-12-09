import { useEffect, useState } from "react";
import { SelectField, TextField, InlineNotice } from "@faako/ui";
import { placementSlots } from "../../../travel-with-ease-api/src/content/placement-catalogue.js";
import Button from "./ActionButton.jsx";
import MediaLibrary from "./MediaLibrary.jsx";
import "../styles/image-placements.css";
const defaults = {
  imageId: null,
  mobileImageId: null,
  focalX: 50,
  focalY: 50,
  mobileFocalX: 50,
  mobileFocalY: 50,
  layout: "default",
  alt: "",
};
export default function ImagePlacements({ page, body, change, api, session, slotIds = null, includeCollections = slotIds === null, title }) {
  const canEditGeometry = session.user.role === "platform_admin";
  const [selection, setSelection] = useState(""),
    [picker, setPicker] = useState(null),
    [warning, setWarning] = useState(""),
    [chosen, setChosen] = useState({});
  useEffect(() => {
    let active = true;
    void api
      .get("/api/agent/media", { responseMode: "data" })
      .then((result) => {
        if (active)
          setChosen(
            Object.fromEntries(result.items.map((item) => [item.id, item])),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api]);
  const targets = placementSlots(page).filter(slot => !slotIds || slotIds.includes(slot.id)).map((slot) => ({
    ...slot,
    key: `slot:${slot.id}`,
    value: body.imagePlacements?.[slot.id],
    update: (value) => {
      const next = { ...body.imagePlacements };
      if (value) next[slot.id] = value;
      else delete next[slot.id];
      change("imagePlacements", next);
    },
  }));
  const collections = !includeCollections ? [] :
    page === "services"
      ? ["entries"]
      : ["packages", "articles", "tips"].filter((key) => body[key]?.length);
  for (const collection of collections)
    for (const [index, record] of (body[collection] || []).entries())
      targets.push({
        key: `${collection}:${record.id || record.slug || index}`,
        label: record.title || record.heading || `Image ${index + 1}`,
        shape: "Cover photograph",
        minWidth: 1280,
        value: record.imagePlacement,
        update: (value) =>
          change(
            collection,
            body[collection].map((item, i) =>
              i === index
                ? {
                    ...item,
                    ...(collection === "entries" && !item.id
                      ? { id: crypto.randomUUID() }
                      : {}),
                    ...(!value && collection !== "entries"
                      ? { imageId: null }
                      : {}),
                    imagePlacement: value || undefined,
                  }
                : item,
            ),
          ),
      });
  const target = targets.find((item) => item.key === selection) || targets[0],
    value = { ...defaults, ...target?.value };
  const update = (key, next) => target.update({ ...value, [key]: next });
  if (!target) return null;
  return (
    <section
      className="workspace-panel image-placements"
      aria-label="Images and layout"
    >
      <h3>
        {title || (page === "site-appearance"
          ? "Shared website imagery"
          : "Section image")}
      </h3>

      <SelectField
        label="Image placement"
        value={target?.key || ""}
        onChange={(event) => {
          setSelection(event.target.value);
          setPicker(null);
          setWarning("");
        }}
        options={targets.map((item) => ({
          value: item.key,
          label: item.label,
        }))}
      />
      {target && (
        <>
          {canEditGeometry && <p>Recommended width: {target.minWidth}px · {target.shape}</p>}
          <div className="image-placement-preview">
            {value.imageId ? (
              <img
                src={`/api/agent/media/${value.imageId}/preview`}
                alt={value.alt || "Selected draft image"}
                loading="lazy"
              />
            ) : (
              <p>
                Using the approved default image.
              </p>
            )}
            {canEditGeometry && chosen[value.imageId] && (
              <p>
                {chosen[value.imageId].width} × {chosen[value.imageId].height}px
              </p>
            )}
          </div>
          <div className="editor-actions">
            <Button icon="media" onClick={() => setPicker("desktop")}>
              {value.imageId ? "Replace desktop image" : "Choose desktop image"}
            </Button>
            <Button icon="media" onClick={() => setPicker("mobile")}>
              {value.mobileImageId
                ? "Replace mobile image"
                : "Choose mobile image"}
            </Button>
            <Button
              icon="refresh"
              onClick={() => {
                // Editors may reset source images without changing the
                // Superadmin-controlled focal points or layout of this slot.
                if (canEditGeometry) target.update(null);
                else target.update({ ...value, imageId: null, mobileImageId: null, alt: "" });
                setPicker(null);
                setWarning("");
              }}
            >
              Reset to approved image
            </Button>
          </div>
          <p>
            {value.mobileImageId
              ? "Separate mobile image selected."
              : "Uses desktop image on mobile."}
          </p>
          {value.mobileImageId && (
            <div className="image-placement-preview">
              {(
                <img
                  src={`/api/agent/media/${value.mobileImageId}/preview`}
                  alt="Selected mobile draft image"
                  loading="lazy"
                />
              )}
              {canEditGeometry && chosen[value.mobileImageId] && (
                <p>
                  Mobile: {chosen[value.mobileImageId].width} ×{" "}
                  {chosen[value.mobileImageId].height}px
                </p>
              )}
            </div>
          )}
          {warning && (
            <InlineNotice title="Image resolution" message={warning} />
          )}
          {canEditGeometry && target.split && (
            <SelectField
              label="Image position"
              value={value.layout}
              onChange={(event) => update("layout", event.target.value)}
              options={[
                { value: "default", label: "Approved layout" },
                { value: "left", label: "Image left" },
                { value: "right", label: "Image right" },
              ]}
            />
          )}
          {canEditGeometry && !target.id?.startsWith("cta-") && (
            <div className="image-placement-focus">
              {[
                ["focalX", "Desktop horizontal focus"],
                ["focalY", "Desktop vertical focus"],
                ["mobileFocalX", "Mobile horizontal focus"],
                ["mobileFocalY", "Mobile vertical focus"],
              ].map(([key, label]) => (
                <TextField
                  key={key}
                  label={label}
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={value[key]}
                  onChange={(event) => {
                    const n = Number(event.target.value);
                    if (Number.isFinite(n) && n >= 0 && n <= 100)
                      update(key, n);
                  }}
                  hint="0–100%; centre is 50%."
                />
              ))}
            </div>
          )}
          {!target.id?.startsWith("cta-") &&
            target.id !== "footer-background" && (
              <TextField
                label="Placement alternative text"
                maxLength={500}
                value={value.alt}
                onChange={(event) => update("alt", event.target.value)}
                hint="Optional accessibility override, not a visible caption."
              />
            )}
          {picker && (
            <div>
              <h4>
                {picker === "mobile" ? "Mobile" : "Desktop"} image library
              </h4>
              <Button icon="close" onClick={() => setPicker(null)}>
                Close image library
              </Button>
              <MediaLibrary
                assetKind={target.id?.startsWith("cta-") ? "brand" : "photo"}
                api={api}
                session={session}
                onSelect={(item) => {
                  setChosen((current) => ({ ...current, [item.id]: item }));
                  setWarning(
                    item.width < target.minWidth
                      ? canEditGeometry ? `This image is ${item.width}px wide; ${target.minWidth}px is recommended. It will not be enlarged during processing.` : "Choose a higher-resolution image for a sharper result."
                      : "",
                  );
                  update(
                    picker === "mobile" ? "mobileImageId" : "imageId",
                    item.id,
                  );
                  setPicker(null);
                }}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
