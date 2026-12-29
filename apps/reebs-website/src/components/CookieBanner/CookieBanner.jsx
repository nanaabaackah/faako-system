import { useEffect, useState } from 'react';
import {
  readReebsAnalyticsPrefs,
  REEBS_COOKIE_PREFS_OPEN_EVENT,
  REEBS_ANALYTICS_PREFS_STORAGE_KEY,
  updateReebsGoogleAnalyticsConsent,
} from "../../utils/analytics";
import { STOREFRONT_CART_ENABLED } from "../../config/storefrontCommerce.js";
import "./CookieBanner.css";

// While online ordering and booking are paused there is no cart, checkout or
// payment, so the banner names only what the site stores now (WEB-07).
const ESSENTIAL_SUMMARY = STOREFRONT_CART_ENABLED
  ? "Essential storage keeps your cart, booking drafts, checkout and account secure. Optional analytics helps us improve the site. Payment details stay with your payment provider."
  : "Essential storage keeps your form drafts, currency choice and sign-in secure. Optional analytics helps us improve the site.";
const ESSENTIAL_DETAIL = STOREFRONT_CART_ENABLED
  ? "Required for cart, checkout, booking drafts, account access, security, and this consent choice."
  : "Required for form drafts, your currency choice, sign-in, security, and this consent choice.";

const CONSENT_COOKIE_NAME = 'reebsCookieConsent_v2';
const CONSENT_MAX_AGE_SECONDS = 150 * 24 * 60 * 60;

const readConsentCookie = () => {
  if (typeof document === 'undefined') return '';
  const prefix = `${CONSENT_COOKIE_NAME}=`;
  const cookiePart = document.cookie
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix));
  return cookiePart ? decodeURIComponent(cookiePart.slice(prefix.length)) : '';
};

const writeConsentCookie = (value) => {
  if (typeof document === 'undefined') return;
  const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  document.cookie = `${CONSENT_COOKIE_NAME}=${encodeURIComponent(value)}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${isSecure ? '; Secure' : ''}`;
};

const CookieBanner = () => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false);
  const [marketingAllowed, setMarketingAllowed] = useState(false);

  useEffect(() => {
    const consentValue = readConsentCookie();
    const savedPrefs = readReebsAnalyticsPrefs();
    const hasValidConsentCookie = ['accepted', 'rejected', 'customized'].includes(consentValue);
    setIsVisible(!hasValidConsentCookie || !savedPrefs);
    setAnalyticsAllowed(Boolean(savedPrefs?.analytics));
    setMarketingAllowed(Boolean(savedPrefs?.marketing));

    const handleOpenPreferences = () => {
      const current = readReebsAnalyticsPrefs();
      setAnalyticsAllowed(Boolean(current?.analytics));
      setMarketingAllowed(Boolean(current?.marketing));
      setIsExpanded(true);
      setIsVisible(true);
    };

    window.addEventListener(REEBS_COOKIE_PREFS_OPEN_EVENT, handleOpenPreferences);
    return () => window.removeEventListener(REEBS_COOKIE_PREFS_OPEN_EVENT, handleOpenPreferences);
  }, []);

  const persistPreferences = (prefs) => {
    try {
      localStorage.setItem(REEBS_ANALYTICS_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch (err) {
      console.warn('Unable to store cookie preferences', err);
    }

    updateReebsGoogleAnalyticsConsent(prefs);
  };

  const closeBanner = () => {
    setIsVisible(false);
    setIsExpanded(false);
  };

  const handleRejectAll = () => {
    setAnalyticsAllowed(false);
    setMarketingAllowed(false);
    persistPreferences({
      necessary: true,
      analytics: false,
      marketing: false,
    });
    writeConsentCookie('rejected');
    closeBanner();
  };

  const handleAcceptAll = () => {
    setAnalyticsAllowed(true);
    setMarketingAllowed(true);
    persistPreferences({
      necessary: true,
      analytics: true,
      marketing: true,
    });
    writeConsentCookie('accepted');
    closeBanner();
  };

  const handleSavePreferences = () => {
    persistPreferences({
      necessary: true,
      analytics: analyticsAllowed,
      marketing: marketingAllowed,
    });
    writeConsentCookie('customized');
    closeBanner();
  };

  if (!isVisible) return null;

  return (
    <aside
      className={`cookie-banner ${isExpanded ? 'is-expanded' : ''}`}
      role="region"
      aria-live="polite"
      aria-label="Cookie settings"
    >
      <div className="cookie-shell">
        <div className="cookie-copy">
          <h3 className="cookie-title">Cookie Settings</h3>
          <p className="cookie-sub">
            {ESSENTIAL_SUMMARY}
            {' '}
            Read our
            {' '}
            <a href="/privacy-policy" className="cookie-link">Privacy and Cookie Policy</a>
            .
          </p>
        </div>

        <div className="cookie-actions">
          <button type="button" className="cookie-btn cookie-decline" onClick={handleRejectAll}>
            Reject all
          </button>
          <button
            type="button"
            className="cookie-btn cookie-customize-btn"
            onClick={() => setIsExpanded((open) => !open)}
            aria-expanded={isExpanded}
          >
            {isExpanded ? 'Hide options' : 'Customize'}
          </button>
          <button type="button" className="cookie-btn cookie-accept" onClick={handleAcceptAll}>
            Accept all
          </button>
        </div>

        <div className={`cookie-preferences ${isExpanded ? 'is-open' : ''}`}>
          <div className="cookie-preference-card is-locked">
            <div>
              <p>Essential</p>
              <small>{ESSENTIAL_DETAIL}</small>
            </div>
            <span className="cookie-chip">Always on</span>
          </div>

          <div className="cookie-preference-card">
            <div>
              <p>Analytics</p>
              <small>Page paths, device/browser type, approximate region, and performance signals.</small>
            </div>
            <label className="cookie-switch">
              <input
                type="checkbox"
                checked={analyticsAllowed}
                onChange={(event) => setAnalyticsAllowed(event.target.checked)}
                aria-label="Toggle analytics cookies"
              />
              <span className="cookie-switch-slider" aria-hidden="true" />
            </label>
          </div>

          <div className="cookie-preference-card">
            <div>
              <p>Marketing</p>
              <small>Optional promotion preferences and campaign measurement where enabled.</small>
            </div>
            <label className="cookie-switch">
              <input
                type="checkbox"
                checked={marketingAllowed}
                onChange={(event) => setMarketingAllowed(event.target.checked)}
                aria-label="Toggle marketing cookies"
              />
              <span className="cookie-switch-slider" aria-hidden="true" />
            </label>
          </div>

          <div className="cookie-preferences-actions">
            <button type="button" className="cookie-btn cookie-save-btn" onClick={handleSavePreferences}>
              Save choices
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default CookieBanner;
