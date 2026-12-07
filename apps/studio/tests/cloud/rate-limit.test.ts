import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import { writeSession, type CloudEnv } from "../../src/cloud/auth.ts";
import {
  apiRateLimits,
  rateLimitApi,
  rateLimitMcp,
  rateLimitMcpToken,
  rateLimitOAuth,
  type RateLimiter,
} from "../../src/cloud/rate-limit.ts";
import worker from "../../src/cloud/worker.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const origin = "https://studio.example";
const env: CloudEnv = {
  APP_ORIGIN: origin,
  GITHUB_CLIENT_ID: "client",
  GITHUB_CLIENT_SECRET: "client-secret-value",
  SESSION_SECRET: "test-session-secret-at-least-32-characters",
  ASSETS: { fetch: async () => new Response("app") },
};

/** Allows `allowed` calls per key, like the binding does within one window. */
function limiter(allowed: number) {
  const used = new Map<string, number>();
  const keys: string[] = [];
  const binding: RateLimiter = {
    async limit({ key }) {
      keys.push(key);
      const count = (used.get(key) ?? 0) + 1;
      used.set(key, count);
      return { success: count <= allowed };
    },
  };
  return { binding, keys };
}

const api = (path: string, headers: Record<string, string> = {}) =>
  new Request(origin + path, { headers: { "CF-Connecting-IP": "203.0.113.7", ...headers } });

test("上限を超えた /api への要求は 429 と Retry-After を返す", async () => {
  const user = limiter(2);
  const limited = { ...env, API_RATE_LIMIT_USER: user.binding };
  for (let i = 0; i < 2; i++)
    assert.equal(await rateLimitApi(api("/api/library"), limited, { user: 42 }), null);
  const response = await rateLimitApi(api("/api/library"), limited, { user: 42 });
  assert.equal(response?.status, 429);
  assert.equal(response?.headers.get("Retry-After"), String(apiRateLimits.user.simple.period));
  assert.match(await response!.text(), /リクエストが多すぎます/);
  assert.deepEqual(user.keys, ["42", "42", "42"]);
  // Another user is counted separately.
  assert.equal(await rateLimitApi(api("/api/library"), limited, { user: 43 }), null);
});

test("MCP の要求は GitHub のユーザー ID だけで数え、IP では数えない", async () => {
  const user = limiter(1);
  const ip = limiter(0);
  const limited = { ...env, API_RATE_LIMIT_MCP: user.binding, API_RATE_LIMIT_IP: ip.binding };
  const request = api("/mcp");
  assert.equal(await rateLimitMcp(request, limited, 42), null);
  const response = await rateLimitMcp(request, limited, 42);
  assert.equal(response?.status, 429);
  assert.equal(response?.headers.get("Retry-After"), String(apiRateLimits.mcp.simple.period));
  assert.deepEqual(user.keys, ["42", "42"]);
  assert.deepEqual(ip.keys, []);
  // The limiter is optional, as for /api.
  assert.equal(await rateLimitMcp(request, env, 42), null);
});

test("ダッシュボードと検索の読み取りが上限に達しても原稿は開ける", async () => {
  const user = limiter(1);
  const background = limiter(2);
  const ip = limiter(3);
  const limited = {
    ...env,
    API_RATE_LIMIT_USER: user.binding,
    API_RATE_LIMIT_USER_BACKGROUND: background.binding,
    API_RATE_LIMIT_IP: ip.binding,
  };
  const call = (path: string) => rateLimitApi(api(path), limited, { user: 42 });
  assert.equal(await call("/api/origin-branch"), null);
  assert.equal(await call("/api/source?purpose=search"), null);
  assert.equal((await call("/api/source?purpose=search"))?.status, 429);
  assert.equal(await call("/api/source"), null);
  assert.deepEqual(user.keys, ["42"]);
  assert.deepEqual(ip.keys, [
    "background:203.0.113.7",
    "background:203.0.113.7",
    "background:203.0.113.7",
    "203.0.113.7",
  ]);
});

test("IP 単位の上限は未ログインでも効き、IP ごとに数える", async () => {
  const ip = limiter(1);
  const limited = { ...env, API_RATE_LIMIT_IP: ip.binding };
  assert.equal(await rateLimitApi(api("/api/session"), limited), null);
  assert.equal((await rateLimitApi(api("/api/session"), limited))?.status, 429);
  assert.equal(
    await rateLimitApi(api("/api/session", { "CF-Connecting-IP": "203.0.113.8" }), limited),
    null,
  );
  assert.deepEqual(ip.keys, ["203.0.113.7", "203.0.113.7", "203.0.113.8"]);
});

test("バインディングが無ければ何度でも通り、/api 以外は数えない", async () => {
  for (let i = 0; i < 1000; i++)
    assert.equal(await rateLimitApi(api("/api/library"), env, { user: 42 }), null);
  const user = limiter(0);
  const ip = limiter(0);
  const limited = { ...env, API_RATE_LIMIT_USER: user.binding, API_RATE_LIMIT_IP: ip.binding };
  assert.equal(await rateLimitApi(api("/"), limited, { user: 42 }), null);
  assert.equal(await rateLimitApi(api("/assets/index.js"), limited, { user: 42 }), null);
  assert.deepEqual([...user.keys, ...ip.keys], []);
});

test("IP が取れない環境では IP 単位を数えず、ユーザー単位だけを見る", async () => {
  const ip = limiter(0);
  const user = limiter(0);
  const request = new Request(origin + "/api/library");
  const limited = { ...env, API_RATE_LIMIT_IP: ip.binding, API_RATE_LIMIT_USER: user.binding };
  assert.equal(await rateLimitApi(request, limited), null);
  assert.equal((await rateLimitApi(request, limited, { user: 1 }))?.status, 429);
  assert.deepEqual(ip.keys, []);
});

test("制限の確認に失敗しても要求は止めず、構造化ログに残す", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const broken: RateLimiter = {
    async limit() {
      throw new Error("binding failed with token ghp_secret");
    },
  };
  const limited = { ...env, API_RATE_LIMIT_USER: broken };
  assert.equal(await rateLimitApi(api("/api/library"), limited, { user: 42 }), null);
  const line = JSON.parse(error.mock.calls[0]![0] as string);
  assert.equal(line.event, "rate_limit_unavailable");
  assert.equal(line.error, "Error");
  assert.ok(!JSON.stringify(error.mock.calls).includes("ghp_secret"));
});

test("Worker は未ログインでも IP の上限で /api を 429 にし、アセットは数えない", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const ip = limiter(2);
  const limited = { ...env, API_RATE_LIMIT_IP: ip.binding };
  const call = (path: string) => worker.fetch(api(path), limited);
  assert.equal((await call("/api/library")).status, 401);
  assert.equal((await call("/api/library")).status, 401);
  const response = await call("/api/library");
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await call("/")).status, 200);
  assert.equal(ip.keys.length, 3);
});

test("Worker はログイン済みなら GitHub のユーザー ID で数え、他のユーザーは影響を受けない", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const user = limiter(1);
  const limited = { ...env, API_RATE_LIMIT_USER: user.binding };
  const cookie = async (userId: number, login: string) =>
    (
      await writeSession({ token: "user-token", login, userId, expires: Date.now() + 600_000 }, env)
    ).split(";")[0]!;
  const call = async (userId: number, login: string) =>
    worker.fetch(api("/api/session", { Cookie: await cookie(userId, login) }), limited);
  assert.equal((await call(1, "alice")).status, 200);
  assert.equal((await call(1, "alice")).status, 429);
  assert.equal((await call(2, "bob")).status, 200);
  assert.deepEqual(user.keys, ["1", "1", "2"]);
});

test("5xx は path・status・error 名だけを JSON 1 行で出し、秘密情報を含めない", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const secrets = ["ghp_user_token", "manuscript body text", "sk-api-key", "session-cookie-value"];
  const cookie = (
    await writeSession(
      {
        token: secrets[0]!,
        login: "author",
        userId: 7,
        repo: "author/manuscripts",
        branch: "main",
        expires: Date.now() + 600_000,
      },
      env,
    )
  ).split(";")[0]!;
  const crash = {
    ...env,
    ASSETS: {
      fetch: async () => {
        throw new RangeError(secrets.join(" "));
      },
    },
  };
  const response = await worker.fetch(
    new Request(origin + "/assets/app.js?token=" + secrets[0], {
      headers: { Cookie: cookie, "CF-Ray": "ray-1" },
    }),
    crash,
  );
  assert.equal(response.status, 500);
  assert.equal(error.mock.calls.length, 1);
  const [line] = error.mock.calls[0]!;
  assert.equal(typeof line, "string");
  assert.deepEqual(JSON.parse(line as string), {
    event: "worker_error",
    method: "GET",
    path: "/assets/app.js",
    status: 500,
    error: "RangeError",
    ray: "ray-1",
  });
  for (const secret of [...secrets, cookie, "author/manuscripts"])
    assert.ok(!(line as string).includes(secret), secret);
});

test("GitHub への接続失敗などの 5xx 応答も記録し、4xx は記録しない", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("network");
    }),
  );
  const cookie = (
    await writeSession(
      {
        token: "user-token",
        login: "author",
        repo: "author/manuscripts",
        branch: "main",
        expires: Date.now() + 600_000,
      },
      env,
    )
  ).split(";")[0]!;
  const response = await worker.fetch(api("/api/library", { Cookie: cookie }), env);
  assert.equal(response.status, 502);
  assert.deepEqual(
    error.mock.calls.map(([line]) => JSON.parse(line as string)),
    [
      {
        event: "worker_error",
        method: "GET",
        path: "/api/library",
        status: 502,
        error: "Error",
      },
    ],
  );
  error.mockClear();
  assert.equal((await worker.fetch(api("/api/library"), env)).status, 401);
  assert.equal(error.mock.calls.length, 0);
});

test("GET /authorize も /token と同じ IP の枠で数え、他の GET は数えない", async () => {
  const oauth = limiter(1);
  const limited = { ...env, API_RATE_LIMIT_OAUTH: oauth.binding };
  assert.equal(await rateLimitOAuth(api("/authorize"), limited), null);
  const response = await rateLimitOAuth(api("/authorize"), limited);
  assert.equal(response?.status, 429);
  assert.equal(response?.headers.get("Retry-After"), String(apiRateLimits.oauth.simple.period));
  assert.equal(await rateLimitOAuth(api("/.well-known/oauth-authorization-server"), limited), null);
  assert.deepEqual(oauth.keys, ["203.0.113.7", "203.0.113.7"]);
});

test("Bearer トークン付きの /mcp だけを IP ごとに数え、トークンなしは数えない", async () => {
  const ip = limiter(1);
  const limited = { ...env, API_RATE_LIMIT_MCP_IP: ip.binding };
  const mcp = (headers: Record<string, string> = {}) => api("/mcp", headers);
  assert.equal(await rateLimitMcpToken(mcp(), limited), null);
  assert.equal(await rateLimitMcpToken(mcp({ Authorization: "Basic abc" }), limited), null);
  assert.deepEqual(ip.keys, []);
  assert.equal(await rateLimitMcpToken(mcp({ Authorization: "Bearer a:b:c" }), limited), null);
  const response = await rateLimitMcpToken(mcp({ Authorization: "Bearer a:b:c" }), limited);
  assert.equal(response?.status, 429);
  assert.equal(response?.headers.get("Retry-After"), String(apiRateLimits.mcpIp.simple.period));
  assert.equal(
    await rateLimitMcpToken(api("/api/session", { Authorization: "Bearer x" }), limited),
    null,
  );
  assert.equal(await rateLimitMcpToken(mcp({ Authorization: "Bearer x" }), env), null);
});
