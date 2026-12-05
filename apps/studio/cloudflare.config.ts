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
      AI: bindings.ai(),
      ASSETS: bindings.assets(),
      APP_ORIGIN: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      WORKERS_AI_ALLOWED_USER_IDS: bindings.secret(),
      // Per user and per Cloudflare location; the allowance is approximate.
      WORKERS_AI_LIMITER: bindings.rateLimit({
        namespace: "97",
        simple: { limit: 10, period: 60 },
      }),
    },
  },
});
