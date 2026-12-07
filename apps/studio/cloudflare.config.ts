import { bindings, defineConfig, exports } from "cf/config";
import { apiRateLimits } from "./src/cloud/rate-limit.ts";

export default defineConfig({
  worker: {
    name: "zenn-book-studio",
    compatibilityDate: "2026-11-29",
    // global_fetch_strictly_public: the provider fetches client metadata documents (CIMD).
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    entrypoint: "./src/cloud/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: true,
    },
    exports: { GithubTokenRefresh: exports.durableObject({ storage: "sqlite" }) },
    observability: { enabled: true },
    env: {
      GITHUB_TOKEN_REFRESH: bindings.durableObject({
        worker: "zenn-book-studio",
        exportName: "GithubTokenRefresh",
      }),
      ASSETS: bindings.assets(),
      OAUTH_KV: bindings.kv(),
      APP_ORIGIN: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GITHUB_APP_SLUG: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      CLOUDFLARE_CLIENT_ID: bindings.secret(),
      CLOUDFLARE_CLIENT_SECRET: bindings.secret(),
      API_RATE_LIMIT_USER: bindings.rateLimit(apiRateLimits.user),
      API_RATE_LIMIT_USER_BACKGROUND: bindings.rateLimit(apiRateLimits.background),
      API_RATE_LIMIT_IP: bindings.rateLimit(apiRateLimits.ip),
      API_RATE_LIMIT_MCP: bindings.rateLimit(apiRateLimits.mcp),
      API_RATE_LIMIT_OAUTH: bindings.rateLimit(apiRateLimits.oauth),
      API_RATE_LIMIT_MCP_IP: bindings.rateLimit(apiRateLimits.mcpIp),
      CSP_MODE: bindings.secret(),
    },
  },
});
