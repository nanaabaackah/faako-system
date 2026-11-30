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
