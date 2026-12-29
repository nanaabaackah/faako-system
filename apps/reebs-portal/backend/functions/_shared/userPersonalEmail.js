const PERSONAL_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizePersonalEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

export const isValidPersonalEmail = (value) =>
  !value || PERSONAL_EMAIL_PATTERN.test(value);

