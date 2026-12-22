import { Button } from "@faako/ui";
import NavigationIcon from "./NavigationIcon.jsx";
import { actionIconFor, iconPlacement } from "../lib/actionIcon.js";

// Keep Faako semantics and variants. The icon follows the shared convention:
// pass `icon` to choose one, `icon={null}` for none, or omit it to derive it from
// the label. Placement is never chosen per button.
export default function ActionButton({ icon, loading = false, loadingLabel = "Working…", children, className = "", disabled, ...props }) {
  const name = icon === undefined ? actionIconFor(children) : icon;
  const placement = name ? iconPlacement(name) : "start";
  const glyph = (name || loading) && <span className={`action-icon${placement === "start" ? " action-icon--start" : ""}`} aria-hidden="true">{loading ? <span className="twe-action-spinner" /> : <NavigationIcon name={name} />}</span>;
  return <Button className={`twe-action-button${loading ? " is-loading" : ""} ${className}`} aria-busy={loading || undefined} disabled={disabled || loading} {...props}>
    {placement === "start" && glyph}
    <span className="action-label">{loading ? loadingLabel : children}</span>
    {placement === "end" && glyph}
  </Button>;
}
