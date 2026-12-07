/**
 * The Worker's entry (`cloudflare.config.ts`). It puts the OAuth 2.1 provider of the remote MCP
 * endpoint in front of the web app (`worker.ts`), which stays importable without the provider
 * (the library needs `cloudflare:workers`, which only the Workers runtime has).
 *
 * Order of handling:
 * 1. `APP_ORIGIN` must be valid and the request must be addressed to it, for every route.
 * 2. `/token`, `/register`, `GET /authorize` and `/mcp` with a bearer token are rate limited per IP
 *    before they reach the provider.
 * 3. The provider: `/authorize`, `/token`, `/register` and the `/.well-known/*` metadata, and `/mcp`
 *    for a request with a valid token (`mcp.ts`).
 * 4. Everything else goes to the default handler: the sign-in pages (`/auth/mcp/*`), then the web app,
 *    which has its own Origin check for browser requests.
 *
 * The security headers and `Cache-Control: no-store` are set on whatever answers, unless the
 * response already has them.
 */
import { appOriginResponse } from "./app-origin.ts";
import { mcpApiHandler } from "./mcp.ts";
import { createMcpOAuthProvider, type McpContext, type McpEnv } from "./mcp-oauth.ts";
import { logWorkerError } from "./observability.ts";
import { rateLimitMcpToken, rateLimitOAuth } from "./rate-limit.ts";
import { applySecurityHeaders, cspMode } from "./security-headers.ts";
import worker from "./worker.ts";

export { GithubTokenRefresh } from "./auth.ts";

const provider = createMcpOAuthProvider({ apiHandler: mcpApiHandler, defaultHandler: worker });

async function answer(request: Request, env: McpEnv, ctx: McpContext) {
  try {
    return (
      appOriginResponse(request, env) ??
      (await rateLimitOAuth(request, env)) ??
      (await rateLimitMcpToken(request, env)) ??
      (await provider.fetch(request, env, ctx))
    );
  } catch (error) {
    // The web app logs the 5xx responses it makes; this is for what the provider or `/mcp` throws.
    logWorkerError(request, 500, error);
    return new Response("サーバー内部でエラーが発生しました。時間をおいて再試行してください", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

export default {
  async fetch(request: Request, env: McpEnv, ctx: McpContext) {
    const response = await answer(request, env, ctx);
    const result = new Response(request.method === "HEAD" ? null : response.body, response);
    if (!result.headers.has("Cache-Control")) result.headers.set("Cache-Control", "no-store");
    applySecurityHeaders(result.headers, cspMode(env.CSP_MODE));
    return result;
  },
};
