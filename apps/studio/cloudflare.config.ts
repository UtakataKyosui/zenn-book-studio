import { bindings, defineConfig } from "cf/config";
import { apiRateLimits } from "./src/cloud/rate-limit.ts";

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
    observability: { enabled: true },
    env: {
      ASSETS: bindings.assets(),
      APP_ORIGIN: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      CLOUDFLARE_CLIENT_ID: bindings.secret(),
      CLOUDFLARE_CLIENT_SECRET: bindings.secret(),
      API_RATE_LIMIT_USER: bindings.rateLimit(apiRateLimits.user),
      API_RATE_LIMIT_USER_BACKGROUND: bindings.rateLimit(apiRateLimits.background),
      API_RATE_LIMIT_IP: bindings.rateLimit(apiRateLimits.ip),
    },
  },
});
