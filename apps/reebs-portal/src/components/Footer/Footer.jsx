import React, { useEffect, useState } from 'react';
import { AppBottomBar } from '@faako/ui';
import "./Footer.css";
import { Link } from 'react-router-dom';
import { ArrowRight, Call, Facebook, Instagram, Location, Sms, Whatsapp } from 'iconsax-react';
import { SUPPORTED_CURRENCY_CODES as SUPPORTED_CURRENCIES } from '@faako/finance';
import { useCart } from '../CartContext/CartContext';
import {
  clearExpiringDraft,
  loadExpiringDraft,
  saveExpiringDraft,
} from '@faako/utils';
import { buildWebsiteUrl } from '/src/utils/website';
import { REEBS_CONTACT } from "@faako/config";

const MENU_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/about', label: 'About Us' },
  { to: '/rentals', label: 'Rentals' },
  { to: '/shop', label: 'Shop' },
  { to: '/book', label: 'Book a party' },
  { to: '/contact', label: 'Contact' },
];

const ACCOUNT_LINKS = [
  { to: '/login', label: 'Staff login', local: true },
  { to: '/customer-login', label: 'Customer login' },
  { to: '/book', label: 'Booking portal' },
  { to: '/checkout', label: 'Checkout' },
];

const COMPANY_LINKS = [
  { to: '/faq', label: 'FAQ' },
  { to: '/refund-policy', label: 'Refund policy' },
  { to: '/delivery-policy', label: 'Delivery policy' },
  { to: '/privacy-policy', label: 'Privacy policy' },
  { to: '/terms-of-service', label: 'Terms of service' },
];

const FOOTER_PROMO_DRAFT_KEY = "footerPromoDraft";

function Footer() {
  const [email, setEmail] = useState('');
  const { currency, rates } = useCart();

  useEffect(() => {
    const savedDraft = loadExpiringDraft(FOOTER_PROMO_DRAFT_KEY);
    if (typeof savedDraft === "string") {
      setEmail(savedDraft);
    }
  }, []);

  useEffect(() => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      clearExpiringDraft(FOOTER_PROMO_DRAFT_KEY);
      return;
    }
    saveExpiringDraft(FOOTER_PROMO_DRAFT_KEY, normalizedEmail);
  }, [email]);

  const rateFormatter = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });

  const conversionRows = SUPPORTED_CURRENCIES
    .filter((code) => code !== 'GHS')
    .map((code) => ({
      code,
      rate: rateFormatter.format(1 / Math.max(Number(rates?.[code] || 0), Number.EPSILON)),
      isActive: code === currency,
    }));

  const handlePromoSubmit = (event) => {
    event.preventDefault();
    const leadEmail = email.trim();
    clearExpiringDraft(FOOTER_PROMO_DRAFT_KEY);

    if (typeof window === "undefined") return;

    const targetUrl = new URL(buildWebsiteUrl('/contact'));
    if (leadEmail) {
      targetUrl.searchParams.set("leadEmail", leadEmail);
    }

    window.location.assign(targetUrl.toString());
  };

  return (
    <footer className="site-footer" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">Site footer</h2>

      <section
        className="footer-promo"
        aria-label="Plan your party with REEBS"
        data-no-reveal="true"
      >
        <div className="footer-promo-content">
          <p className="footer-promo-kicker">Plan your next celebration</p>
          <h3>Bring your party vision to life with REEBS.</h3>
          <form className="footer-promo-form" onSubmit={handlePromoSubmit}>
            <label htmlFor="footer-email" className="sr-only">Email address</label>
            <input
              id="footer-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Email address"
              aria-label="Email address"
            />
            <button type="submit">
              <span>Book your party</span>
              <ArrowRight aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>

      <div className="footer-main">
        <div className="footer-brand">
          <a className="footer-logo" href={buildWebsiteUrl('/')}>
            <img
              src="/imgs/brand/reebs_logo2.svg"
              alt="REEBS Logo"
              width="176"
              height="96"
              loading="lazy"
              decoding="async"
            />
          </a>
        </div>

        <div className="footer-right">
          <div className="footer-columns">
            <nav className="footer-column" aria-label="Main links">
              <h3>Menu</h3>
              {MENU_LINKS.map((link) => (
                <a key={link.to} href={buildWebsiteUrl(link.to)} className="footer-link">
                  {link.label}
                </a>
              ))}
            </nav>

            <nav className="footer-column" aria-label="Account links">
              <h3>Accounts</h3>
              {ACCOUNT_LINKS.map((link) => (
                link.local ? (
                  <Link key={link.to} to={link.to} className="footer-link">
                    {link.label}
                  </Link>
                ) : (
                  <a key={link.to} href={buildWebsiteUrl(link.to)} className="footer-link">
                    {link.label}
                  </a>
                )
              ))}
            </nav>

            <nav className="footer-column" aria-label="Company links">
              <h3>Company</h3>
              {COMPANY_LINKS.map((link) => (
                <a key={link.to} href={buildWebsiteUrl(link.to)} className="footer-link">
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="footer-column" aria-label="Social links">
              <h3>Social</h3>
              <a
                href="https://www.facebook.com/reebspartythemes"
                target="_blank"
                rel="noreferrer"
                className="footer-link footer-social-link"
              >
                <Facebook />
                <span>Facebook</span>
              </a>
              <a
                href="https://www.instagram.com/reebspartythemes_/"
                target="_blank"
                rel="noreferrer"
                className="footer-link footer-social-link"
              >
                <Instagram />
                <span>Instagram</span>
              </a>
              <a
                href="https://www.tiktok.com/@reebspartythemes_"
                target="_blank"
                rel="noreferrer"
                className="footer-link footer-social-link"
              >
                <span aria-hidden="true" className="footer-social-monogram">T</span>
                <span>TikTok</span>
              </a>
              <a
                href={REEBS_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link footer-social-link"
              >
                <Whatsapp />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>

          <div className="footer-contact-list footer-contact-under">
            <a href="https://maps.app.goo.gl/ykfi2iVEBfEneTx16" target="_blank" rel="noreferrer">
              <Location size="18" variant="Linear" />
              <span>Sakumono Broadway, Tema, Ghana</span>
            </a>
            <a href={REEBS_CONTACT.phoneHref}>
              <Call size="18" variant="Linear" />
              <span>{REEBS_CONTACT.phoneDisplay}</span>
            </a>
            <a href="mailto:info@reebspartythemes.com">
              <Sms size="18" variant="Linear" />
              <span>info@reebspartythemes.com</span>
            </a>
            <p className="footer-hours">Open Monday to Saturday | 8:30am - 7:00pm</p>
          </div>
        </div>
      </div>

      <section className="footer-rates" aria-labelledby="footer-rates-heading">
        <div className="footer-rates-head">
          <div>
            <h3 id="footer-rates-heading">Currency Conversion</h3>
          </div>
          <span className="footer-rates-active">Active: {currency}</span>
        </div>

        <div className="footer-rates-row" role="list" aria-label="Currency conversion rates">
          {conversionRows.map((row) => (
            <div
              key={row.code}
              className={`footer-rate-pill ${row.isActive ? 'is-active' : ''}`.trim()}
              role="listitem"
            >
              <span className="footer-rate-base">1 {row.code}</span>
              <span className="footer-rate-equals">=</span>
              <strong className="footer-rate-value">{row.rate}</strong>
              <span className="footer-rate-code">GHS</span>
            </div>
          ))}
        </div>
      </section>

      <AppBottomBar variant="footer" />
    </footer>
  );
}

export default Footer;
