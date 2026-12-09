import { Button } from "@faako/ui";
import NavigationIcon from "./NavigationIcon.jsx";

// Keep Faako semantics and variants; add an explicit, decorative action glyph.
export default function ActionButton({ icon = "arrow", iconPosition = "end", loading = false, loadingLabel = "Working…", children, className = "", disabled, ...props }) {
  return <Button className={`twe-action-button${loading ? " is-loading" : ""} ${className}`} aria-busy={loading || undefined} disabled={disabled || loading} {...props}>
    {iconPosition === "start" && (icon || loading) && <span className="action-icon action-icon--start" aria-hidden="true">{loading ? <span className="twe-action-spinner" /> : <NavigationIcon name={icon} />}</span>}
    <span className="action-label">{loading ? loadingLabel : children}</span>
    {iconPosition !== "start" && (icon || loading) && <span className="action-icon" aria-hidden="true">{loading ? <span className="twe-action-spinner" /> : <NavigationIcon name={icon} />}</span>}
  </Button>;
}
