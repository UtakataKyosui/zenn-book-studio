import { cloudflareRoute } from "./cloudflare-auth.ts";
import { WritingGenerationError } from "../server/generate-writing.ts";
import { isAppRoutePath } from "../shared/app-route.ts";
import { authRoute, readSession, type CloudEnv, type Session } from "./auth.ts";
import { writingKeys } from "./api/account.ts";
import { json, text } from "./api/common.ts";
import { openedRepository } from "./api/handler.ts";
import { runPrivate } from "./api/private.ts";
import { findPrivateRoute } from "./api/routes.ts";
import { appOriginResponse } from "./app-origin.ts";
import { logWorkerError } from "./observability.ts";
import { rateLimitApi } from "./rate-limit.ts";
import { HttpError } from "./github.ts";
import { applySecurityHeaders, cspMode } from "./security-headers.ts";

export { GithubTokenRefresh } from "./auth.ts";

// Files whose URL changes whenever their content does: Vite's build output directly under
// `/assets/` (a content hash in each name), and vendored files under a versioned directory.
const pinnedAssetDirectories = ["/vendor/typst/v0.7.0-noto2.003/", "/assets/noto-sans-jp-5.3.1/"];
const isPinnedAsset = (pathname: string) =>
  /^\/assets\/[^/]+$/.test(pathname) ||
  pinnedAssetDirectories.some((directory) => pathname.startsWith(directory));

/**
 * Lets browsers keep a pinned file for a year. The app serves files itself, so Void's own
 * immutable policy for hashed files never sees these responses.
 */
function pinnedAssetCache(request: Request, pathname: string, asset: Response) {
  if (
    !["GET", "HEAD"].includes(request.method) ||
    asset.status !== 200 ||
    !isPinnedAsset(pathname) ||
    asset.headers.get("Content-Type")?.startsWith("text/html")
  )
    return asset;
  const cached = new Response(asset.body, asset);
  cached.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return cached;
}

/** The checks every request passes, in front of the routes. `response` ends the request here. */
export async function prepare(
  request: Request,
  env: CloudEnv,
): Promise<{ response: Response } | { session: Session | null }> {
  const url = new URL(request.url);
  const foreign = appOriginResponse(request, env);
  if (foreign) return { response: foreign };
  if (
    !["GET", "HEAD"].includes(request.method) &&
    (request.headers.get("Origin") !== env.APP_ORIGIN ||
      request.headers.get("Content-Type") !== "application/json") &&
    url.pathname !== "/auth/logout"
  )
    return { response: text("Forbidden", 403) };
  const auth = await authRoute(request, env);
  if (auth) return { response: auth };
  const session = await readSession(request, env);
  const cloudflare = await cloudflareRoute(request, env, session);
  if (cloudflare) return { response: cloudflare };
  const limited = await rateLimitApi(request, env, {
    user: session && (session.userId ?? session.login),
  });
  if (limited) return { response: limited };
  if (url.pathname === "/api/session")
    return {
      response: json({
        online: true,
        login: session?.login ?? null,
        userId: session?.userId,
        repo: session?.repo ?? null,
        branch: session?.branch ?? null,
      }),
    };
  return { session };
}

/** Answers what `prepare` let through: the web app's files, or the signed-in user's API. */
export async function route(
  request: Request,
  env: CloudEnv,
  session: Session | null,
  fail: (error: unknown) => Response,
): Promise<Response> {
  const url = new URL(request.url);
  const privateRoute =
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/preview/") ||
    url.pathname === "/images" ||
    url.pathname.startsWith("/images/") ||
    url.pathname === "/manuscripts" ||
    url.pathname.startsWith("/manuscripts/");
  if (!privateRoute) {
    // A screen's address is not a file; the app reads it from the URL once index.html loads.
    // `/index.html` is the service worker's app shell; the static assets would redirect it to `/`,
    // which shows the welcome page to a visitor without a session (`pages/index.island.tsx`).
    const asset = await env.ASSETS.fetch(
      isAppRoutePath(url.pathname) || url.pathname === "/index.html"
        ? new Request(new URL("/", url), request)
        : request,
    );
    // The SPA fallback can return index.html (200) for an old hashed chunk.
    // Never let the service worker cache that HTML as a JavaScript/CSS asset.
    if (
      url.pathname.startsWith("/assets/") &&
      asset.headers.get("Content-Type")?.startsWith("text/html")
    ) {
      return text("アプリのファイルが更新されました。画面を開き直してください", 404);
    }
    return pinnedAssetCache(request, url.pathname, asset);
  }
  return runPrivate(request, env, session, privateApi, fail);
}

async function privateApi(request: Request, env: CloudEnv, session: Session) {
  const url = new URL(request.url);
  const migrated = findPrivateRoute(request.method, url.pathname);
  if (migrated) return migrated(request, env, session);
  if (url.pathname === "/api/writing-keys") return writingKeys(request, env, session);
  openedRepository(session);
  return text("Not found", 404);
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError || error instanceof WritingGenerationError)
    return text(error.message, error.status);
  return text("サーバー内部でエラーが発生しました。時間をおいて再試行してください", 500);
}

export default {
  async fetch(request: Request, env: CloudEnv) {
    let response: Response;
    let failure: unknown;
    const fail = (error: unknown) => {
      failure = error;
      return errorResponse(error);
    };
    try {
      const prepared = await prepare(request, env);
      response =
        "response" in prepared
          ? prepared.response
          : await route(request, env, prepared.session, fail);
    } catch (error) {
      response = fail(error);
    }
    logWorkerError(request, response.status, failure);
    const result = new Response(request.method === "HEAD" ? null : response.body, response);
    result.headers.set("Cache-Control", response.headers.get("Cache-Control") ?? "no-store");
    applySecurityHeaders(result.headers, cspMode(env.CSP_MODE));
    return result;
  },
};
