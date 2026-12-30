import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { gzipSync } from "node:zlib";
import { preparePortalFonts } from "./scripts/prepare-portal-fonts.mjs";
// Measure static entry dependencies, not lazy editor chunks. The limits are
// provisional regression guardrails against the Dec 8 release build baseline.
function portalPerformanceBudget() {
  return {
    name: "twe-portal-performance-budget",
    apply: "build",
    generateBundle(_options, bundle) {
      const seen = new Set();
      const visit = (name) => {
        const entry = bundle[name];
        if (!entry || entry.type !== "chunk" || seen.has(name)) return;
        seen.add(name);
        entry.imports.forEach(visit);
      };
      Object.values(bundle).filter(item => item.type === "chunk" && item.isEntry)
        .forEach(item => visit(item.fileName));
      const initialJs = [...seen].reduce((bytes, name) => bytes + gzipSync(bundle[name].code).byteLength, 0);
      const css = Object.values(bundle).filter(item => item.type === "asset" && item.fileName.endsWith(".css"));
      const largestCss = Math.max(0, ...css.map(item => gzipSync(item.source).byteLength));
      // The phone photo (HEIC) decoder loads only when such a file is chosen,
      // so it has its own budget and must never join the initial load.
      const isDecoder = item => Object.keys(item.modules).some(id => id.includes("/heic-to/"));
      const chunks = Object.values(bundle).filter(item => item.type === "chunk");
      const decoder = chunks.filter(isDecoder);
      const largestJs = Math.max(0, ...chunks.filter(item => !isDecoder(item)).map(item => gzipSync(item.code).byteLength));
      const decoderJs = Math.max(0, ...decoder.map(item => gzipSync(item.code).byteLength));
      const decoderInitial = decoder.some(item => seen.has(item.fileName));
      const report = { initialJs, largestJs, largestCss, decoderJs, staticChunks: seen.size };
      this.info("TWE performance budget (gzip bytes): " + JSON.stringify(report));
      if (initialJs > 180000 || largestJs > 160000 || largestCss > 40000 || decoderJs > 850000 || decoderInitial) {
        this.error("TWE portal asset budget exceeded: " + JSON.stringify(report));
      }
    },
  };
}
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const portalPort = Number(env.TWE_PORTAL_PORT || 5188);
  if (!Number.isInteger(portalPort) || portalPort < 1024 || portalPort > 65535) throw new Error("Choose a valid local portal port.");
  const proxyTarget = env.TWE_API_PROXY_TARGET || "http://127.0.0.1:3090";
  if (!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(proxyTarget)) throw new Error("Local portal API proxy must use an explicit 127.0.0.1 port.");
  if ((command === "build" && (env.TWE_WORKSPACE_PREVIEW === "true" || env.VITE_TWE_LOCAL_WORKSPACE === "true")) ||
      (env.TWE_WORKSPACE_PREVIEW === "true" && (env.APP_ENV !== "development" || env.NODE_ENV === "production"))) {
    throw new Error("Workspace preview is only available through the local development server.");
  }
  if (command === "build" && ["staging", "production"].includes(env.APP_ENV) && env.VITE_API_BASE_URL?.trim()) {
    throw new Error("Hosted staff portal builds require an empty VITE_API_BASE_URL for same-origin Access sessions.");
  }
  return preparePortalFonts().then(() => ({
    plugins: [react(), portalPerformanceBudget()],
    server: {
      host: "127.0.0.1",
      port: portalPort,
      strictPort: true,
      proxy: {
        "/api": proxyTarget,
        ...(env.TWE_WORKSPACE_PREVIEW === "true" ? { "/__workspace": proxyTarget } : {}),
      },
    },
  }));
});
