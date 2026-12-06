import { VitePWA } from "vite-plugin-pwa";

/**
 * Navigations the service worker must leave to the server: their responses depend on the login
 * session or the open repository, and /auth carries the OAuth redirects. Workbox tests this
 * against pathname + search.
 */
export const privateNavigation = /^\/(api|auth|preview|images|manuscripts)(\/|\?|$)/;

/**
 * Static HTML pages the server answers itself (/terms, /privacy). They are not precached, so a
 * navigation to them must not fall back to the app shell.
 */
export const staticPageNavigation = /^\/(terms|privacy)(\.html)?(\?|$)/;

interface RouteMatch {
  url: URL;
  sameOrigin: boolean;
}

// Workbox serializes these with toString(), so they cannot use anything outside their bodies.

/** Built chunks carry a content hash in their names, so a cached copy is always correct. */
export const isBuiltAsset = ({ url, sameOrigin }: RouteMatch) =>
  sameOrigin && url.pathname.startsWith("/assets/");

/** The Typst compiler and fonts (28 MB). The version is in the path. */
export const isTypstAsset = ({ url, sameOrigin }: RouteMatch) =>
  sameOrigin && url.pathname.startsWith("/vendor/typst/v0.7.0-noto2.003/");

/** Editor files without a version in their path. */
export const isEditorAsset = ({ url, sameOrigin }: RouteMatch) =>
  sameOrigin && url.pathname.startsWith("/vendor/vditor/");

/**
 * Generates /sw.js on build. The app registers it itself (src/client/main.tsx), and the manifest
 * and icons are served from public/.
 */
export function pwa() {
  return VitePWA({
    injectRegister: false,
    manifest: false,
    // No skipWaiting: open tabs may hold unsaved manuscripts and lazily load chunks of their
    // version, so a new version waits until they close.
    registerType: "prompt",
    workbox: {
      // Keep the UI and every lazy JS/CSS chunk in the same deployment. Cloudflare removes
      // old hashed files on deploy, so runtime-only caching loses unused chunks in open tabs.
      // Large dictionaries, models, and Wasm still load on demand.
      // Keep large lazy chunks in the precache instead of silently skipping files over 2 MiB.
      maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      globPatterns: [
        "index.html",
        "assets/**/*.{js,css}",
        "assets/KaTeX_*.woff2",
        "manifest.webmanifest",
        "icon*",
      ],
      // Precache "/" rather than "/index.html": a host may redirect the latter, and a
      // redirected response cannot answer a navigation.
      manifestTransforms: [
        async (entries) => ({
          manifest: entries.map((entry) =>
            entry.url === "index.html" ? { ...entry, url: "/" } : entry,
          ),
        }),
      ],
      navigateFallback: "/",
      navigateFallbackDenylist: [privateNavigation, staticPageNavigation],
      clientsClaim: true,
      skipWaiting: false,
      cleanupOutdatedCaches: true,
      runtimeCaching: [
        {
          urlPattern: isBuiltAsset,
          handler: "CacheFirst",
          options: {
            cacheName: "studio-assets",
            expiration: { maxEntries: 400 },
          },
        },
        {
          urlPattern: isTypstAsset,
          handler: "CacheFirst",
          options: { cacheName: "studio-typst-v0.7.0-noto2.003" },
        },
        {
          urlPattern: isEditorAsset,
          handler: "StaleWhileRevalidate",
          options: { cacheName: "studio-vditor" },
        },
      ],
    },
  });
}
