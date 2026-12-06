import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import worker from "../../src/cloud/worker.ts";
import type { CloudEnv } from "../../src/cloud/auth.ts";

const origin = "https://studio.example";

test("利用規約とプライバシーポリシーはログインなしで静的アセットから返す", async () => {
  const requested: string[] = [];
  const env: CloudEnv = {
    APP_ORIGIN: origin,
    GITHUB_CLIENT_ID: "client",
    GITHUB_CLIENT_SECRET: "test-secret",
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    ASSETS: {
      fetch: async (request) => {
        requested.push(new URL(request.url).pathname);
        return new Response("<!doctype html>", {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      },
    },
  };
  for (const path of ["/terms", "/privacy", "/legal.css", "/screenshots/dashboard.png"]) {
    const response = await worker.fetch(new Request(origin + path), env);
    assert.equal(response.status, 200, path);
  }
  assert.deepEqual(requested, ["/terms", "/privacy", "/legal.css", "/screenshots/dashboard.png"]);
  // 原稿の配信経路は、これまでどおりログインが必要。
  assert.equal((await worker.fetch(new Request(origin + "/manuscripts/a.png"), env)).status, 401);
});
