import { editorialFields } from "./editorial-fields.js";
import { placementSlots } from "./placement-catalogue.js";

// Compare saved content, not autosave events or mutable audit metadata.
const omitted = new Set(["id", "created_at", "updated_at", "editorId", "revisionId"]);
const mediaKeys = /^(?:imageId|mobileImageId|headerLogoId|scrolledLogoId|footerLogoId|faviconId|socialImageId)$/;
const readable = key => String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase());
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const identity = value => isObject(value) ? value.slug || value.serviceSlug || value.countryCode || value.id || (value.day != null ? `day:${value.day}` : null) : null;
const recordLabel = (value, fallback) => value?.title || value?.heading || value?.name || value?.label || value?.countryCode || (value?.day != null ? `Day ${value.day}` : fallback);
const equal = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]))) || (isObject(a) && isObject(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k])));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const displayValue = (value, key) => {
  if (value === undefined || value === null || value === "") return null;
  if (mediaKeys.test(key)) return typeof value === "string" && uuid.test(value) ? { mediaId: value } : null;
  if (key === "galleryImageIds") return Array.isArray(value) && value.length ? value.filter(id => typeof id === "string" && uuid.test(id)).map(mediaId => ({ mediaId })) : null;
  if (key === "amountMinor" && typeof value === "number") return new Intl.NumberFormat("en-GH", { style:"currency",currency:"GHS" }).format(value/100);
  if (typeof value === "string" && uuid.test(value)) return "Referenced item";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(v => recordLabel(v, typeof v === "string" ? v : "Item")).join(", ");
  return recordLabel(value, "Content");
};

export function compareContent(page, before, after) {
  const changes = [];
  const labels = new Map((editorialFields[page] || []).map(([key, label]) => [key, label]));
  const placements = new Map(placementSlots(page).map(slot => [slot.id, slot.label]));
  function add(section, key, a, b, label = ({ imageId:"Image",mobileImageId:"Mobile image",headerLogoId:"Header logo",scrolledLogoId:"Scrolled header mark",footerLogoId:"Footer logo",galleryImageIds:"Gallery",amountMinor:"Price" })[key] || readable(key)) {
    const previous = displayValue(a, key), next = displayValue(b, key);
    if (equal(previous, next)) return;
    changes.push({ section, field: label, type: previous === null ? "added" : next === null ? "removed" : "modified", before: previous, after: next });
  }
  function walk(a, b, path = []) {
    if (equal(a, b)) return;
    const key = path.at(-1) || "content";
    const section = path.length > 1 ? path.slice(0, -1).map(readable).join(" · ") : readable(page);
    if (key === "galleryImageIds") { add(section,key,a,b); return; }
    if (isObject(a) || isObject(b)) {
      if (a != null && !isObject(a) || b != null && !isObject(b)) {
        add(section, key, a, b); return;
      }
      for (const field of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
        if (omitted.has(field)) continue;
        if (key === "editorialCopy" && labels.has(field)) {
          const [group, ...parts] = labels.get(field).split(" · ");
          add(group, field, a?.[field], b?.[field], parts.join(" · ") || group);
        } else {
          walk(a?.[field], b?.[field], [...path, placements.get(field) || field]);
        }
      }
      return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
      const oldItems = Array.isArray(a) ? a : [];
      const newItems = Array.isArray(b) ? b : [];
      const keyed = [...oldItems, ...newItems].length > 0 && [...oldItems, ...newItems].every(identity)
        && new Set(oldItems.map(identity)).size === oldItems.length && new Set(newItems.map(identity)).size === newItems.length;
      if (keyed) {
        const old = new Map(oldItems.map(item => [identity(item), item]));
        const next = new Map(newItems.map(item => [identity(item), item]));
        for (const id of new Set([...old.keys(), ...next.keys()])) {
          const label = recordLabel(next.get(id) || old.get(id), "Record");
          walk(old.get(id), next.get(id), [...path, label]);
        }
        if (oldItems.length === newItems.length && oldItems.every(item => next.has(identity(item))) && !equal(oldItems.map(identity), newItems.map(identity))) {
          add(section, key, oldItems.map(item => recordLabel(item, "Item")), newItems.map(item => recordLabel(item, "Item")), "Order");
        }
      } else if ([...oldItems, ...newItems].some(isObject)) {
        for (let i = 0; i < Math.max(oldItems.length, newItems.length); i++) {
          walk(oldItems[i], newItems[i], [...path, recordLabel(newItems[i] || oldItems[i], `Item ${i + 1}`)]);
        }
      } else add(section, key, oldItems.length ? oldItems : null, newItems.length ? newItems : null);
      return;
    }
    add(section, key, a, b);
  }
  walk(before || {}, after || {});
  return changes;
}
