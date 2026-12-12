import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vite-plus/test";
import { GET, PUT } from "../../routes/api/settings.ts";

const store = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  failPut: false,
}));

// Void's KV client reads the Worker's binding, so tests replace it with a map.
vi.mock("void/kv", () => ({
  kv: {
    map: (prefix: string) => ({
      get: async (key: string) => store.data.get(`${prefix}:${key}`) ?? null,
      put: async (key: string, value: unknown) => {
        if (store.failPut) throw Error("KV PUT failed: 429 Too Many Requests");
        store.data.set(`${prefix}:${key}`, value);
      },
    }),
  },
}));

const origin = "https://studio.example";
const env = {
  APP_ORIGIN: origin,
  SESSION_SECRET: "test-session-secret-at-least-32-characters",
};

const settings = {
  wrapTerms: ["Agentic Coding", "MCP"],
  notationRules: ["サーバ → サーバー"],
  autofixOnSave: false,
  saveCheckOnSave: true,
  aiCheckOnSave: true,
  previewLayout: "side",
  writingModel: "anthropic/claude-opus-5-5",
};

beforeEach(() => {
  store.data.clear();
  store.failPut = false;
});

/** The part of Hono's context that the handlers and Void's validator use. */
function context(session: { userId?: number } | null, data?: unknown, expected = session?.userId) {
  const request = new Request(origin + "/api/settings", {
    method: data === undefined ? "GET" : "PUT",
    headers: {
      "Content-Type": "application/json",
      ...(expected && { "X-Studio-User-Id": String(expected) }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const variables = new Map<string, unknown>([["githubSession", session]]);
  return {
    env,
    req: {
      raw: request,
      header: (name: string) => request.headers.get(name) ?? undefined,
      json: () => request.json(),
    },
    get: (name: string) => variables.get(name),
    set: (name: string, value: unknown) => variables.set(name, value),
    json: (value: unknown) => Response.json(value),
  };
}

const account = (userId?: number) => ({
  token: "user-token",
  login: "author",
  userId,
  expires: Date.now() + 600_000,
});

const call = (handler: unknown, c: ReturnType<typeof context>) =>
  (handler as (c: unknown) => Promise<Response>)(c);

test("設定は保存するまで null で、保存すると同じ GitHub アカウントだけが読める", async () => {
  assert.deepEqual(await (await call(GET, context(account(123)))).json(), { settings: null });
  const saved = await call(PUT, context(account(123), { settings }));
  assert.equal(saved.status, 200);
  assert.deepEqual([...store.data.keys()], ["settings:v1:123"]);
  assert.deepEqual(await (await call(GET, context(account(123)))).json(), { settings });
  assert.deepEqual(await (await call(GET, context(account(456)))).json(), { settings: null });
});

test("ログインしていないときは 401、userId のないセッションは 409", async () => {
  assert.equal((await call(GET, context(null))).status, 401);
  assert.equal((await call(GET, context(account(undefined)))).status, 409);
});

test("別タブでログインしたアカウントの設定を取得・更新しない", async () => {
  for (const expected of [123, 0]) {
    assert.equal((await call(GET, context(account(456), undefined, expected))).status, 409);
    assert.equal((await call(PUT, context(account(456), { settings }, expected))).status, 409);
  }
  assert.equal(store.data.size, 0);
});

test("設定の形が正しくないときは Void の検証が 400 を返し、何も保存しない", async () => {
  for (const bad of [
    {},
    { settings: { ...settings, wrapTerms: "MCP" } },
    { settings: { ...settings, aiCheckOnSave: "yes" } },
    { settings: { ...settings, previewLayout: "right" } },
    { settings: { ...settings, wrapTerms: Array.from({ length: 201 }, (_, i) => "t" + i) } },
    { settings: { ...settings, notationRules: ["x".repeat(201)] } },
  ]) {
    assert.equal((await call(PUT, context(account(123), bad))).status, 400);
  }
  assert.equal(store.data.size, 0);
});

test("プレビューの配置のない古い保存値も、そのまま読める", async () => {
  const { previewLayout: _omitted, ...old } = settings;
  store.data.set("settings:v1:123", old);
  assert.deepEqual(await (await call(GET, context(account(123)))).json(), { settings: old });
});

test("保存した値が今の形に合わないときは、未保存として返す", async () => {
  store.data.set("settings:v1:123", { wrapTerms: 1 });
  assert.deepEqual(await (await call(GET, context(account(123)))).json(), { settings: null });
});

test("KV が書き込みを断ったときは、待ってから試すよう伝える", async () => {
  store.failPut = true;
  const response = await call(PUT, context(account(123), { settings }));
  assert.equal(response.status, 503);
  assert.match(await response.text(), /少し待って/);
});
