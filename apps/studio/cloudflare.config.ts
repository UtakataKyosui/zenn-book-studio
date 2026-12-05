import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "zenn-book-studio",
    compatibilityDate: "2026-11-29",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/cloud/worker.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: true,
    },
    env: {
      ASSETS: bindings.assets(),
      APP_ORIGIN: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      CLOUDFLARE_CLIENT_ID: bindings.secret(),
      CLOUDFLARE_CLIENT_SECRET: bindings.secret(),
      CLOUDFLARE_OAUTH_SCOPES: bindings.secret(),
    },
  },
});
