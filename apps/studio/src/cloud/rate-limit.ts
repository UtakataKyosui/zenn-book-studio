import { logRateLimitUnavailable, logRateLimited } from "./observability.ts";

/** The Workers Rate Limiting binding (`bindings.rateLimit()` in cloudflare.config.ts). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The bindings are optional: local development and tests run without them, and then nothing is limited. */
export interface RateLimitEnv {
  API_RATE_LIMIT_USER?: RateLimiter;
  API_RATE_LIMIT_IP?: RateLimiter;
  API_RATE_LIMIT_USER_BACKGROUND?: RateLimiter;
  API_RATE_LIMIT_MCP?: RateLimiter;
  API_RATE_LIMIT_OAUTH?: RateLimiter;
}

/**
 * Requests per `period` seconds (the binding only allows 10 or 60), counted per key in each Cloudflare location.
 * GitHub allows 5,000 API calls per hour per user, and one /api request makes about 3 to 5 of them
 * (a repository snapshot is 3 calls). 30 requests a minute keeps a signed-in user near that quota only
 * when sustained for close to an hour, while a normal session stays below 10 a minute.
 * The IP limit is looser because one address can be shared (school, office), and mainly stops floods.
 */
export const apiRateLimits = {
  user: { namespace: "134001", simple: { limit: 30, period: 60 } },
  background: { namespace: "134003", simple: { limit: 120, period: 60 } },
  ip: { namespace: "134002", simple: { limit: 120, period: 60 } },
  mcp: { namespace: "134004", simple: { limit: 60, period: 60 } },
  oauth: { namespace: "134005", simple: { limit: 30, period: 60 } },
} as const;

/** The caller is identified by the GitHub user ID once signed in; an unauthenticated request has only its IP. */
export interface RateLimitCaller {
  user?: string | number | null;
}

type Check = readonly [
  scope: "ip" | "user" | "mcp" | "oauth",
  limiter: RateLimiter | undefined,
  key: string | null,
];

/** Answers 429 for the first check that is over its limit; a limiter that is missing or fails never blocks. */
async function rejectOverLimit(request: Request, checks: Check[], background: boolean) {
  for (const [scope, limiter, key] of checks) {
    if (!limiter || !key) continue;
    try {
      if ((await limiter.limit({ key })).success) continue;
    } catch (error) {
      logRateLimitUnavailable(request, error);
      continue;
    }
    logRateLimited(request, scope);
    return new Response("リクエストが多すぎます。しばらく待ってから再試行してください", {
      status: 429,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": String(
          apiRateLimits[scope === "user" && background ? "background" : scope].simple.period,
        ),
      },
    });
  }
  return null;
}

/**
 * Rejects a request to /api/* that exceeds the per-IP or per-user limit with 429 and Retry-After.
 * Returns null when the request may continue. A limiter that is missing or fails never blocks the request.
 */
export async function rateLimitApi(
  request: Request,
  env: RateLimitEnv,
  caller: RateLimitCaller = {},
): Promise<Response | null> {
  const { pathname, searchParams } = new URL(request.url);
  if (!pathname.startsWith("/api/")) return null;
  const background =
    request.method === "GET" &&
    (pathname === "/api/origin-branch" ||
      (pathname === "/api/source" && searchParams.get("purpose") === "search"));
  const ip = request.headers.get("CF-Connecting-IP");
  const user = caller.user == null ? null : String(caller.user);
  return rejectOverLimit(
    request,
    [
      ["ip", env.API_RATE_LIMIT_IP, ip && background ? `background:${ip}` : ip],
      ["user", background ? env.API_RATE_LIMIT_USER_BACKGROUND : env.API_RATE_LIMIT_USER, user],
    ],
    background,
  );
}

/**
 * Counts a request to the MCP endpoint against its own per-user limit, keyed by the GitHub user ID,
 * so that `initialize` and `tools/list` of an MCP client do not use up the quota of the web app.
 * There is no per-IP limit: hosted MCP clients share addresses, and a request only reaches the
 * endpoint with a valid token.
 */
export function rateLimitMcp(request: Request, env: RateLimitEnv, user: string | number) {
  return rejectOverLimit(request, [["mcp", env.API_RATE_LIMIT_MCP, String(user)]], false);
}

/**
 * Counts a POST to the sign-in provider's `/token` and `/register` against a per-IP limit. These
 * accept unauthenticated requests, so the address is the only key. A hosted MCP client may share an
 * address with others, which is why the limit allows a normal sign-in many times over.
 */
export function rateLimitOAuth(request: Request, env: RateLimitEnv) {
  if (request.method !== "POST") return null;
  const { pathname } = new URL(request.url);
  if (pathname !== "/token" && pathname !== "/register") return null;
  return rejectOverLimit(
    request,
    [["oauth", env.API_RATE_LIMIT_OAUTH, request.headers.get("CF-Connecting-IP")]],
    false,
  );
}
