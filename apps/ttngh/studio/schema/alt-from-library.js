import { useEffect, useRef } from "react";
import { set, unset, useClient, useFormValue } from "sanity";

// Must match the values written by services/ttngh-api/src/media/sync.js (exportToSanity).
// The Studio test reads that file to catch drift.
export const LIBRARY_SOURCE = "TTNGH approved Google Drive library";
export const LIBRARY_ALT_PREFIX = "TTNGH approved image. Alt: ";
const ALT_MAX = 300;

/** Approved alt text recorded on an asset exported by the TTNGH media pipeline, or "". */
export function libraryAlt(asset) {
  if (!asset || asset.source?.name !== LIBRARY_SOURCE || typeof asset.description !== "string") return "";
  if (!asset.description.startsWith(LIBRARY_ALT_PREFIX)) return "";
  return asset.description.slice(LIBRARY_ALT_PREFIX.length).trim().slice(0, ALT_MAX);
}

/**
 * Alt text input that copies the approved alt text from the media library when an
 * editor picks a library image. It never overwrites alt text an editor typed: it only
 * fills an empty field, or replaces text it filled itself when the image is swapped.
 */
export function AltFromLibraryInput(props) {
  const { value, onChange, path, renderDefault } = props;
  const assetRef = useFormValue([...path.slice(0, -1), "asset", "_ref"]);
  const client = useClient({ apiVersion: "2025-02-19" });
  const latest = useRef({ assetRef, value });
  latest.current = { assetRef, value };
  const handled = useRef(null);
  const autoFilled = useRef(null);

  useEffect(() => {
    if (!assetRef || handled.current === assetRef) return;
    const replaceable = !value || (autoFilled.current !== null && value === autoFilled.current);
    handled.current = assetRef;
    if (!replaceable) return;
    client
      .fetch("*[_id == $id][0]{description, source}", { id: assetRef })
      .then(asset => {
        const now = latest.current;
        if (now.assetRef !== assetRef) return;
        const stillReplaceable = !now.value || now.value === autoFilled.current;
        if (!stillReplaceable) return;
        const alt = libraryAlt(asset);
        if (alt) {
          autoFilled.current = alt;
          if (alt !== now.value) onChange(set(alt));
        } else if (now.value && now.value === autoFilled.current) {
          // Text copied from a previous library image no longer describes this one.
          autoFilled.current = null;
          onChange(unset());
        }
      })
      .catch(() => {});
  }, [assetRef, value, client, onChange]);

  return renderDefault(props);
}

export const altInputComponents = { input: AltFromLibraryInput };
