import { AppIcon } from "./AppIcon.jsx";

export default function PortalAction({
  label,
  icon,
  action: _action,
  className = "",
  children,
  ...props
}) {
  // A button shows its label; only an explicit `portal-action--icon` (close,
  // dense table actions) is icon-only, and then the label stays as its name.
  return (
    <button
      {...props}
      type={props.type || "button"}
      aria-label={props["aria-label"] || label}
      title={props["aria-label"] || label}
      className={`ui-erp-action ui-erp-action--secondary ui-erp-action--md portal-action ${className}`}
    >
      <AppIcon icon={icon} size={20} aria-hidden="true" />
      <span className="portal-action__label">{label}</span>
      {children}
    </button>
  );
}
