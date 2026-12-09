/**
 * The Worker's entry. It puts the OAuth 2.1 provider of the remote MCP endpoint in front of the
 * web app (`routes/`), which stays importable without the provider (the library needs
 * `cloudflare:workers`, which only the Workers runtime has).
 *
 * Order of handling:
 * 1. `APP_ORIGIN` must be valid and the request must be addressed to it, for every route.
 * 2. `/token`, `/register`, `GET /authorize` and `/mcp` with a bearer token are rate limited per IP
 *    before they reach the provider.
 * 3. The provider: `/authorize`, `/token`, `/register` and the `/.well-known/*` metadata, and `/mcp`
 *    for a request with a valid token (`src/cloud/mcp.ts`).
 * 4. Everything else goes to the default handler: the sign-in pages (`/auth/mcp/*`), then the checks
 *    in front of the web app (`prepare` in `src/cloud/worker.ts`) and the routes (`routes/`).
 *
 * The security headers and `Cache-Control: no-store` are set on whatever answers, unless the
 * response already has them.
 */
import { defineMiddleware } from "void";
import { appOriginResponse } from "../src/cloud/app-origin.ts";
import { mcpApiHandler } from "../src/cloud/mcp.ts";
import { createMcpOAuthProvider, type McpContext, type McpEnv } from "../src/cloud/mcp-oauth.ts";
import { logWorkerError } from "../src/cloud/observability.ts";
import { rateLimitMcpToken, rateLimitOAuth } from "../src/cloud/rate-limit.ts";
import { applySecurityHeaders, cspMode } from "../src/cloud/security-headers.ts";
import "../src/cloud/route-context.ts";
import { prepare } from "../src/cloud/worker.ts";

const fallthroughHeader = "x-fallthrough";

// The provider needs `APP_ORIGIN`, so it is built by the first request, as before.
let provider: ReturnType<typeof createMcpOAuthProvider> | undefined;

function oauthProvider() {
  return (provider ??= createMcpOAuthProvider({
    apiHandler: mcpApiHandler,
    // Marks the requests the provider does not handle; the middleware sends them to the web app.
    defaultHandler: {
      fetch: () => new Response(null, { status: 204, headers: { [fallthroughHeader]: "1" } }),
    },
  }));
}

type Answer = { response: Response; next?: undefined } | { response?: undefined; next: true };

async function answer(request: Request, env: McpEnv, ctx: McpContext): Promise<Answer> {
  const early =
    appOriginResponse(request, env) ??
    (await rateLimitOAuth(request, env)) ??
    (await rateLimitMcpToken(request, env));
  if (early) return { response: early };
  const response = await oauthProvider().fetch(request, env, ctx);
  return response.headers.has(fallthroughHeader) ? { next: true } : { response };
}

function finish(request: Request, response: Response, env: { CSP_MODE?: string }) {
  const result = new Response(request.method === "HEAD" ? null : response.body, response);
  if (!result.headers.has("Cache-Control")) result.headers.set("Cache-Control", "no-store");
  applySecurityHeaders(result.headers, cspMode(env.CSP_MODE));
  return result;
}

const serverError = () =>
  new Response("サーバー内部でエラーが発生しました。時間をおいて再試行してください", {
    status: 500,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

export default defineMiddleware(async (c, next): Promise<Response | void> => {
  const env = c.env as unknown as McpEnv & { CSP_MODE?: string };
  const request = c.req.raw;
  try {
    const answered = await answer(request, env, c.executionCtx);
    if (answered.response) return finish(request, answered.response, env);
    // The web app: its checks, then the route that answers.
    const prepared = await prepare(request, env);
    if ("response" in prepared) return finish(request, prepared.response, env);
    c.set("githubSession", prepared.session);
    await next();
    // A response the routes did not give (a thrown error) is Hono's own 500; the log has the cause.
    logWorkerError(request, c.res.status, c.get("failure"));
    // Hono ignores what a middleware returns once `next()` has produced the response.
    c.res = finish(request, c.res, env);
    return;
  } catch (error) {
    // The web app logs the 5xx responses it makes; this is for what the provider or `/mcp` throws.
    logWorkerError(request, 500, error);
    return finish(request, serverError(), env);
  }
});
