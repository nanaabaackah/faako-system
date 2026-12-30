// Each page of the website is its own Astro page, and the React islands use a
// MemoryRouter. A react-router navigate() call only changes the in-memory route,
// so moving to another page has to be a real browser navigation.

const CONTACT_LEAD_EMAIL_KEY = "reebs_contact_lead_email";

const hasWindow = () => typeof window !== "undefined";

export const goToPage = (path) => {
  if (!hasWindow() || !path) return;
  window.location.assign(path);
};

const cameFromThisSite = () => {
  try {
    return Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
};

export const goBack = (fallbackPath = "/") => {
  if (!hasWindow()) return;
  if (window.history.length > 1 && cameFromThisSite()) {
    window.history.back();
    return;
  }
  goToPage(fallbackPath);
};

// Carries an email typed into a home or footer sign-up box to the contact form.
export const rememberContactLeadEmail = (email) => {
  const value = String(email || "").trim();
  if (!hasWindow() || !value) return;
  try {
    window.sessionStorage.setItem(CONTACT_LEAD_EMAIL_KEY, value);
  } catch {
    // Storage can be blocked; the contact form then starts empty.
  }
};

export const takeContactLeadEmail = () => {
  if (!hasWindow()) return "";
  try {
    const value = window.sessionStorage.getItem(CONTACT_LEAD_EMAIL_KEY) || "";
    window.sessionStorage.removeItem(CONTACT_LEAD_EMAIL_KEY);
    return value.trim();
  } catch {
    return "";
  }
};
