import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import worker from "../../src/cloud/worker.ts";
import { writeSession, type CloudEnv, type SettingsStore } from "../../src/cloud/auth.ts";

const origin = "https://studio.example";
const base: CloudEnv = {
  APP_ORIGIN: origin,
  GITHUB_CLIENT_ID: "client",
  GITHUB_CLIENT_SECRET: "test-secret",
  GITHUB_APP_SLUG: "zenn-book-studio-test",
  SESSION_SECRET: "test-session-secret-at-least-32-characters",
  ASSETS: { fetch: async () => new Response("app") },
};

function memoryStore(): SettingsStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (key) => (data.has(key) ? JSON.parse(data.get(key)!) : null),
    put: async (key, value) => void data.set(key, value),
  };
}

const settings = {
  wrapTerms: ["Agentic Coding", "MCP"],
  notationRules: ["サーバ → サーバー"],
  autofixOnSave: false,
  saveCheckOnSave: true,
  aiCheckOnSave: true,
};

const account = (userId?: number) => ({
  token: "user-token",
  login: "author",
  userId,
  repo: "author/manuscripts",
  branch: "main",
  expires: Date.now() + 600_000,
});

async function call(env: CloudEnv, userId: number | undefined, method: string, data?: unknown) {
  const cookie = (await writeSession(account(userId), env)).split(";")[0];
  return worker.fetch(
    new Request(origin + "/api/settings", {
      method,
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    }),
    env,
  );
}

test("設定は保存するまで null で、保存すると同じ GitHub アカウントだけが読める", async () => {
  const store = memoryStore();
  const env = { ...base, SETTINGS_KV: store };
  assert.deepEqual(await (await call(env, 123, "GET")).json(), { settings: null });
  const saved = await call(env, 123, "PUT", { settings });
  assert.equal(saved.status, 200);
  assert.deepEqual([...store.data.keys()], ["settings:v1:123"]);
  assert.deepEqual(await (await call(env, 123, "GET")).json(), { settings });
  assert.deepEqual(await (await call(env, 456, "GET")).json(), { settings: null });
});

test("設定の形が正しくないときは保存しない", async () => {
  const store = memoryStore();
  const env = { ...base, SETTINGS_KV: store };
  for (const bad of [
    {},
    { settings: { ...settings, wrapTerms: "MCP" } },
    { settings: { ...settings, aiCheckOnSave: "yes" } },
    { settings: { ...settings, wrapTerms: Array.from({ length: 201 }, (_, i) => "t" + i) } },
    { settings: { ...settings, notationRules: ["x".repeat(201)] } },
  ]) {
    assert.equal((await call(env, 123, "PUT", bad)).status, 400);
  }
  assert.equal(store.data.size, 0);
});

test("保存した値が今の形に合わないときは、未保存として返す", async () => {
  const store = memoryStore();
  store.data.set("settings:v1:123", JSON.stringify({ wrapTerms: 1 }));
  assert.deepEqual(await (await call({ ...base, SETTINGS_KV: store }, 123, "GET")).json(), {
    settings: null,
  });
});

test("userId のないセッション、保存先のない環境、KV の書き込み失敗は理由を返す", async () => {
  const store = memoryStore();
  assert.equal((await call({ ...base, SETTINGS_KV: store }, undefined, "GET")).status, 409);
  assert.equal((await call(base, 123, "GET")).status, 503);
  const failing: SettingsStore = {
    get: async () => null,
    put: async () => {
      throw Error("KV PUT failed: 429 Too Many Requests");
    },
  };
  const response = await call({ ...base, SETTINGS_KV: failing }, 123, "PUT", { settings });
  assert.equal(response.status, 503);
  assert.match(await response.text(), /少し待って/);
});
