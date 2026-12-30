import {
  applyAdminPreferences,
  readAdminPreferences,
} from "@faako/theme/adminPreferences";

const light = {
  "--sys-bg": "#f8f9fb",
  "--sys-bg-elevated": "#eee4d5",
  "--sys-surface": "#fffdf9",
  "--sys-surface-strong": "#ffffff",
  "--sys-border": "rgba(1,12,51,.14)",
  "--sys-border-strong": "rgba(1,12,51,.24)",
  "--sys-text": "#000a1f",
  "--sys-muted": "#656874",
  "--sys-accent": "#010c33",
  "--sys-accent-contrast": "#ffffff",
  "--sys-accent-soft": "rgba(122,184,255,.16)",
  // Status tokens: light values match appSystem.js; set here so switching back from
  // dark restores them.
  "--sys-success": "#19734b",
  "--sys-success-soft": "#e4f3eb",
  "--sys-warning": "#92640d",
  "--sys-warning-soft": "#faf0d8",
  "--sys-danger": "#b42318",
  "--sys-danger-soft": "#fde9e7",
  "--sys-info": "#2563a8",
  "--sys-info-soft": "#e4f0fb",
};

const dark = {
  "--sys-bg": "#081020",
  "--sys-bg-elevated": "#141d30",
  "--sys-surface": "#10192b",
  "--sys-surface-strong": "#182238",
  "--sys-border": "rgba(237,241,248,.18)",
  "--sys-border-strong": "rgba(237,241,248,.32)",
  "--sys-text": "#f4f6fa",
  "--sys-muted": "#b8c1d1",
  "--sys-accent": "#d8b56a",
  "--sys-accent-contrast": "#010c33",
  "--sys-accent-soft": "rgba(216,181,106,.16)",
  "--sys-success": "#8fd6ad",
  "--sys-success-soft": "rgba(143,214,173,.16)",
  "--sys-warning": "#f0cf87",
  "--sys-warning-soft": "rgba(240,207,135,.16)",
  "--sys-danger": "#ffa6a6",
  "--sys-danger-soft": "rgba(255,166,166,.16)",
  "--sys-info": "#9cbffb",
  "--sys-info-soft": "rgba(156,191,251,.16)",
};

export const applyPortalPreferences = (userId, preferences = readAdminPreferences(userId)) => {
  const root = document.documentElement;
  const mediaQuery = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : undefined;
  const applied = applyAdminPreferences(preferences, { root, mediaQuery });
  const tokens = root.getAttribute("data-admin-theme") === "dark" ? dark : light;
  Object.entries(tokens).forEach(([name, value]) => root.style.setProperty(name, value));
  root.style.colorScheme = root.getAttribute("data-admin-theme") === "dark" ? "dark" : "light";
  return applied;
};
