import React from "react";

const warnedMissingIcons = new Set();

// Icons are passed as components from /src/icons/iconSet. There is no lookup
// by name: a namespace import of the icon set kept every icon (each with six
// drawing styles) in the header bundle.
const isRenderableIconComponent = (value) => {
  if (!value) return false;
  if (typeof value === "function") return true;
  return typeof value === "object" && typeof value.render === "function";
};

const resolveIcon = (iconValue) => (isRenderableIconComponent(iconValue) ? iconValue : null);

export function AppIcon({ icon, className, spin, pulse, ...props }) {
  const IconComponent = resolveIcon(icon);
  if (!IconComponent) {
    if (import.meta.env.DEV) {
      const key = String(icon?.iconName || icon?.name || icon || "unknown");
      if (!warnedMissingIcons.has(key)) {
        warnedMissingIcons.add(key);
        console.warn(`[AppIcon] Unable to resolve icon: ${key}`);
      }
    }
    return null;
  }

  const computedClassName = ["app-icon", className, spin || pulse ? "app-icon-spin" : null]
    .filter(Boolean)
    .join(" ");
  const iconProps = {
    ...props,
    className: computedClassName || undefined,
    color: props.color || "currentColor",
    size: props.size || 20,
  };

  return <IconComponent {...iconProps} />;
}

export default AppIcon;
