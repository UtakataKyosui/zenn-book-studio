import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vite-plus/test";
import { absolutizeHead, renderHeadToString, resolveHead } from "void/pages-head";
import type { CloudEnv, Session } from "../../src/cloud/auth.ts";
import WelcomePage from "../../pages/index.island.tsx";
import { head, loader, prerender } from "../../pages/index.server.ts";

// Void's runtime is only needed to build the app; the loader and head() are plain functions here.
vi.mock("void", () => ({
  defineHandler: (handler: unknown) => handler,
  defineHead: (head: unknown) => head,
}));

const origin = "https://studio.example";
const app = '<!doctype html><div id="root"></div><script type="module" src="/assets/index-x.js">';

function context(session: Session | null) {
  const requested: string[] = [];
  const env = {
    APP_ORIGIN: origin,
    ASSETS: {
      fetch: async (request: Request) => {
        requested.push(new URL(request.url).pathname);
        return new Response(app, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      },
    },
  } as unknown as CloudEnv;
  const values = new Map<string, unknown>([["githubSession", session]]);
  const c = {
    env,
    req: { raw: new Request(origin + "/"), url: origin + "/" },
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => void values.set(key, value),
  };
  return { c, requested };
}

const runLoader = (c: unknown) => (loader as unknown as (c: unknown) => Promise<unknown>)(c);

test("セッションの無い / はウェルカム画面を描画し、プリレンダーしない", async () => {
  const { c, requested } = context(null);
  assert.deepEqual(await runLoader(c), {});
  assert.deepEqual(requested, []);
  // A prerender would not know the origin for og:url and og:image.
  assert.equal(prerender, false);
});

test("セッションのある / には編集画面の index.html を返す", async () => {
  const { c, requested } = context({ token: "t", login: "octocat", expires: Date.now() + 60_000 });
  const response = await runLoader(c);
  assert.ok(response instanceof Response);
  assert.equal(await response.text(), app);
  assert.deepEqual(requested, ["/"]);
});

test("og:url と og:image はリクエストのオリジンの絶対 URL になる", () => {
  for (const base of [origin, "https://zenn-book-studio-preview.example.workers.dev"]) {
    const { c } = context(null);
    const pageHead = (head as unknown as (c: unknown, props: object) => object)(c, {});
    const html = renderHeadToString(
      absolutizeHead(resolveHead(undefined, undefined, pageHead), base + "/")!,
    );
    assert.match(html, new RegExp(`<meta property="og:url" content="${base}/">`));
    assert.match(html, new RegExp(`<meta property="og:image" content="${base}/og-image.png">`));
    assert.match(html, /<title>原稿スタジオ<\/title>/);
    assert.match(html, /<link rel="manifest" href="\/manifest.webmanifest">/);
  }
});

test("ウェルカム画面は JavaScript なしで、ログインボタンと各種リンクを表示する", () => {
  const html = renderToString(createElement(WelcomePage));
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /<a data-slot="button" href="\/auth\/login"[^>]*>.*GitHubでログイン<\/a>/);
  for (const heading of [
    "ここから、書きはじめよう。",
    "できること",
    "GitHubの権限と、トークンの扱い",
  ])
    assert.ok(html.includes(heading), heading);
  for (const href of [
    "/terms",
    "/privacy",
    "https://github.com/UtakataKyosui/zenn-book-studio/issues",
  ])
    assert.ok(html.includes(`href="${href}"`), href);
  assert.match(html, /<nav aria-label="フッター">/);
  assert.match(html, /src="\/screenshots\/dashboard.png"/);
});
