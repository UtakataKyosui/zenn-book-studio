import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vite-plus/test";
import middleware from "../../middleware/01.worker.ts";
import { mcpApiHandler } from "../../src/cloud/mcp.ts";
import type { McpContext, McpEnv } from "../../src/cloud/mcp-oauth.ts";
import { errorResponse, route } from "../../src/cloud/worker.ts";
import { sessionCookie, writeSession } from "../../src/cloud/auth.ts";
import { loader as welcomeLoader } from "../../pages/index.server.ts";

// Void's runtime is only needed to build the app; the middleware and the loader are plain functions here.
vi.mock("void", () => ({
  defineMiddleware: (handler: unknown) => handler,
  defineHandler: (handler: unknown) => handler,
  defineHead: (head: unknown) => head,
}));

// The real module imports `cloudflare:workers`, which only the Workers runtime provides.
const provider = vi.hoisted(() => ({
  created: [] as { options: Record<string, any> }[],
  calls: 0,
  respond: (): Response => new Response("provider"),
}));
vi.mock("@cloudflare/workers-oauth-provider", () => {
  class ProviderError extends Error {}
  class OAuthProvider {
    constructor(readonly options: Record<string, any>) {
      provider.created.push(this);
    }
    fetch = vi.fn(async () => {
      provider.calls++;
      return provider.respond();
    });
  }
  return {
    AuthorizationError: ProviderError,
    CimdFetchError: ProviderError,
    OAuthError: ProviderError,
    OAuthProvider,
    authorizationErrorRedirect: () => "",
  };
});

const origin = "https://studio.example";
const env = { APP_ORIGIN: origin } as McpEnv;
const context: McpContext = { waitUntil() {}, passThroughOnException() {} };

type Context = {
  env: McpEnv;
  req: { raw: Request; method: string };
  executionCtx: McpContext;
  res?: Response;
  set(key: string, value: unknown): void;
  get(key: string): unknown;
};
type Handler = (c: Context, next: () => Promise<void>) => Promise<Response | void>;
/** Stands in for the server-rendered welcome page that Void renders when the loader returns props. */
const welcomeHtml = "<!doctype html><title>welcome</title>";
type Loader = (c: Context) => Promise<Response | object>;

// `next` runs the routes, as Void does after the middleware: the page at `/`, else the catch-all route.
const entry = {
  fetch: async (request: Request, env: McpEnv, executionCtx: McpContext) => {
    const values = new Map<string, unknown>();
    const c: Context = {
      env,
      req: { raw: request, method: request.method },
      executionCtx,
      set: (key, value) => void values.set(key, value),
      get: (key) => values.get(key),
    };
    // Like Hono, the response is what the middleware returns before `next()`, else `c.res` after it.
    const returned = await (middleware as unknown as Handler)(c, async () => {
      const fail = (error: unknown) => {
        c.set("failure", error);
        return errorResponse(error);
      };
      if (new URL(request.url).pathname === "/") {
        const page = await (welcomeLoader as unknown as Loader)(c);
        c.res =
          page instanceof Response
            ? page
            : new Response(welcomeHtml, {
                headers: { "Content-Type": "text/html; charset=utf-8" },
              });
        return;
      }
      c.res = await route(request, env as never, c.get("githubSession") as never, fail);
    });
    return returned ?? c.res!;
  },
};

beforeEach(() => {
  provider.respond = () => new Response("provider");
  provider.calls = 0;
});

test("ミドルウェアはリクエストをプロバイダーに渡す", async () => {
  const response = await entry.fetch(
    new Request(origin + "/token", { method: "POST" }),
    env,
    context,
  );
  assert.equal(await response.text(), "provider");
  const [created] = provider.created;
  assert.equal(created.options.apiRoute, "/mcp");
  assert.equal(created.options.apiHandler, mcpApiHandler);
  assert.equal(provider.calls, 1);
});

test("公開先以外のホストと、APP_ORIGIN が不正な環境では、プロバイダーに渡さない", async () => {
  const preview = await entry.fetch(
    new Request("https://preview.workers.dev/token", { method: "POST" }),
    env,
    context,
  );
  assert.equal(preview.status, 403);
  const unset = await entry.fetch(
    new Request(origin + "/mcp"),
    { APP_ORIGIN: "http://insecure.example" } as McpEnv,
    context,
  );
  assert.equal(unset.status, 503);
  const broken = await entry.fetch(
    new Request(origin + "/mcp"),
    { APP_ORIGIN: "x" } as McpEnv,
    context,
  );
  assert.equal(broken.status, 503);
  for (const response of [preview, unset, broken])
    assert.ok(response.headers.get("Content-Security-Policy"));
  assert.equal(provider.calls, 0);
});

test("プロバイダーの応答にもセキュリティヘッダーと no-store を付け、既にあるキャッシュ指定は残す", async () => {
  const plain = await entry.fetch(new Request(origin + "/token", { method: "POST" }), env, context);
  assert.equal(plain.headers.get("Cache-Control"), "no-store");
  assert.equal(plain.headers.get("X-Content-Type-Options"), "nosniff");
  assert.ok(plain.headers.get("Strict-Transport-Security"));
  assert.ok(plain.headers.get("Content-Security-Policy"));

  provider.respond = () =>
    new Response("{}", { headers: { "Cache-Control": "public, max-age=3600" } });
  const metadata = await entry.fetch(
    new Request(origin + "/.well-known/oauth-authorization-server"),
    env,
    context,
  );
  assert.equal(metadata.headers.get("Cache-Control"), "public, max-age=3600");
});

test("プロバイダーが例外を投げても、ログに残してセキュリティヘッダー付きの 500 を返す", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  provider.respond = () => {
    throw new TypeError("secret detail");
  };
  const response = await entry.fetch(
    new Request(origin + "/mcp", { method: "POST" }),
    env,
    context,
  );
  assert.equal(response.status, 500);
  assert.ok(response.headers.get("Content-Security-Policy"));
  assert.doesNotMatch(await response.text(), /secret/);
  assert.deepEqual(
    errors.mock.calls.map(([line]) => JSON.parse(line as string)),
    [{ event: "worker_error", method: "POST", path: "/mcp", status: 500, error: "TypeError" }],
  );
  errors.mockRestore();
});

test("/token と /register への POST は IP ごとの上限を超えるとプロバイダーに渡さず 429 にする", async () => {
  const limit = vi.fn(async () => ({ success: false }));
  const limited = { ...env, API_RATE_LIMIT_OAUTH: { limit } } as McpEnv;
  for (const path of ["/token", "/register"]) {
    const response = await entry.fetch(
      new Request(origin + path, {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.5" },
      }),
      limited,
      context,
    );
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "60");
  }
  assert.equal(provider.calls, 0);
  assert.deepEqual(limit.mock.calls, [[{ key: "203.0.113.5" }], [{ key: "203.0.113.5" }]]);
  // Other routes and methods are not counted.
  await entry.fetch(
    new Request(origin + "/.well-known/oauth-authorization-server"),
    limited,
    context,
  );
  assert.equal(limit.mock.calls.length, 2);
  assert.equal(provider.calls, 1);
});

test("GET /authorize と、Bearer トークン付きの /mcp は上限を超えるとプロバイダーに渡さず 429 にする", async () => {
  const limit = vi.fn(async () => ({ success: false }));
  const headers = { "CF-Connecting-IP": "203.0.113.5" };
  const oauth = await entry.fetch(
    new Request(origin + "/authorize", { headers }),
    { ...env, API_RATE_LIMIT_OAUTH: { limit } } as McpEnv,
    context,
  );
  const mcp = await entry.fetch(
    new Request(origin + "/mcp", { headers: { ...headers, Authorization: "Bearer a:b:c" } }),
    { ...env, API_RATE_LIMIT_MCP_IP: { limit } } as McpEnv,
    context,
  );
  assert.equal(oauth.status, 429);
  assert.equal(mcp.status, 429);
  assert.equal(provider.calls, 0);
  // Without a token the provider answers and nothing is counted.
  await entry.fetch(
    new Request(origin + "/mcp", { headers }),
    { ...env, API_RATE_LIMIT_MCP_IP: { limit } } as McpEnv,
    context,
  );
  assert.equal(limit.mock.calls.length, 2);
  assert.equal(provider.calls, 1);
});

test("プロバイダーが扱わないリクエストは Web アプリに渡し、目印のヘッダーは応答に残さない", async () => {
  provider.respond = () => new Response(null, { status: 204, headers: { "x-fallthrough": "1" } });
  const assets = vi.fn(async () => new Response("asset"));
  const response = await entry.fetch(
    new Request(origin + "/robots.txt"),
    { ...env, ASSETS: { fetch: assets } } as unknown as McpEnv,
    context,
  );
  assert.equal(await response.text(), "asset");
  assert.equal(response.headers.get("x-fallthrough"), null);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.ok(response.headers.get("Content-Security-Policy"));
  assert.equal(assets.mock.calls.length, 1);
});

test("/ はセッションが無いとウェルカム画面、あると編集画面の index.html を返し、どちらにもセキュリティヘッダーを付ける", async () => {
  provider.respond = () => new Response(null, { status: 204, headers: { "x-fallthrough": "1" } });
  const app = '<!doctype html><div id="root"></div><script type="module" src="/assets/index-x.js">';
  const assets = vi.fn(
    async (_request: Request) =>
      new Response(app, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  );
  const appEnv = {
    ...env,
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    ASSETS: { fetch: assets },
  } as unknown as McpEnv;
  const session = await writeSession(
    { token: "t", login: "octocat", expires: Date.now() + 60_000 },
    appEnv as never,
  );
  const cookie = session.split(";")[0]!;
  assert.ok(cookie.startsWith(sessionCookie + "="));

  const welcome = await entry.fetch(new Request(origin + "/"), appEnv, context);
  assert.equal(await welcome.text(), welcomeHtml);
  assert.equal(assets.mock.calls.length, 0);

  const signedIn = await entry.fetch(
    new Request(origin + "/", { headers: { Cookie: cookie } }),
    appEnv,
    context,
  );
  assert.equal(await signedIn.text(), app);
  assert.equal(new URL(assets.mock.calls[0]![0].url).pathname, "/");

  for (const response of [welcome, signedIn]) {
    assert.ok(response.headers.get("Content-Security-Policy"));
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.ok(response.headers.get("Strict-Transport-Security"));
  }
  assert.equal(welcome.headers.get("Cache-Control"), "no-store");
});
