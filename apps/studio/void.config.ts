import { defineConfig } from "void/config";
import { apiRateLimits } from "./src/cloud/rate-limit.ts";

export default defineConfig({
  // Void provisions the KV namespace of the OAuth provider under the name the code already uses.
  inference: { appType: "void", bindings: { kv: "OAUTH_KV" } },
  worker: {
    compatibility_date: "2026-11-29",
    // global_fetch_strictly_public: the provider fetches client metadata documents (CIMD).
    compatibility_flags: ["nodejs_compat", "global_fetch_strictly_public"],
  },
  cloudflare: {
    name: "zenn-book-studio",
    // The existing Worker is served from workers.dev and has preview URLs; Void keeps what it finds in the config.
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
    migrations: [
      {
        tag: "void-durable-github-token-refresh-v1",
        new_sqlite_classes: ["GithubTokenRefreshDurableObject"],
      },
      { tag: "delete-github-token-refresh", deleted_classes: ["GithubTokenRefresh"] },
    ],
  },
});
