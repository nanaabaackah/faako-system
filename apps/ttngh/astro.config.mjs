import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";

const site = process.env.PUBLIC_SITE_URL || "https://thethrivingnetworkgh.org";
const apiOrigin = process.env.PUBLIC_TTNGH_API_ORIGIN;
const connectSources = [
  "'self'",
  "https://www.google-analytics.com",
  "https://region1.google-analytics.com",
];

if (apiOrigin) {
  const parsedApiOrigin = new URL(apiOrigin);
  if (parsedApiOrigin.protocol !== "https:" || parsedApiOrigin.origin !== apiOrigin) {
    throw new Error("PUBLIC_TTNGH_API_ORIGIN must be an exact HTTPS origin");
  }
  connectSources.push(parsedApiOrigin.origin);
}

export default defineConfig({
  site,
  output: "static",
  trailingSlash: "never",
  markdown: { syntaxHighlight: "prism" },
  security: {
    csp: {
      algorithm: "SHA-256",
      directives: [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-src https://challenges.cloudflare.com",
        "form-action 'self'",
        "img-src 'self' data: https://cdn.sanity.io",
        "font-src 'self' data:",
        `connect-src ${connectSources.join(" ")}`,
      ],
      scriptDirective: {
        resources: ["'self'", "https://www.googletagmanager.com", "https://challenges.cloudflare.com"],
      },
      styleDirective: {
        resources: ["'self'"],
      },
    },
  },
  integrations: [react(), sitemap({ filter: page => !new URL(page).pathname.match(/^\/cms\/?$/) })],
});
