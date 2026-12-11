import { defineConfig } from "void/config";
import { apiRateLimits } from "./src/cloud/rate-limit.ts";

export default defineConfig({
  // `SETTINGS_KV` is the namespace behind `void/kv` (src/cloud/user-settings.ts); Void creates it on the first deploy.
  // `OAUTH_KV` is the provider's and stays pinned under `cloudflare.kv_namespaces`.
  inference: { appType: "void", bindings: { kv: "SETTINGS_KV" } },
  worker: {
    compatibility_date: "2026-11-29",
    // global_fetch_strictly_public: the provider fetches client metadata documents (CIMD).
    compatibility_flags: ["nodejs_compat", "global_fetch_strictly_public"],
  },
  cloudflare: {
    name: "zenn-book-studio",
    // The existing Worker is served from workers.dev and has preview URLs; Void keeps what it finds in the config.
    kv_namespaces: [{ binding: "OAUTH_KV", id: "36aae3019a664ec88556ce19f60c0f61" }],
    routes: [],
    workers_dev: true,
    preview_urls: true,
    observability: { enabled: true },
    ratelimits: Object.entries({
      API_RATE_LIMIT_USER: apiRateLimits.user,
      API_RATE_LIMIT_USER_BACKGROUND: apiRateLimits.background,
      API_RATE_LIMIT_IP: apiRateLimits.ip,
      API_RATE_LIMIT_MCP: apiRateLimits.mcp,
      API_RATE_LIMIT_OAUTH: apiRateLimits.oauth,
      API_RATE_LIMIT_MCP_IP: apiRateLimits.mcpIp,
    }).map(([name, { namespace, simple }]) => ({ name, namespace_id: namespace, simple })),
  },
});
