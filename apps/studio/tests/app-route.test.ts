import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { appRoutePath, parseAppRoute, type AppRoute } from "../src/shared/app-route.ts";

const ids = [
  "articles/hello-world.md",
  "articles/v1.0.md",
  "articles/setup.yaml.md",
  "articles/setup.yaml.md.md",
  "articles/notes.md.md",
  "books/demo/intro.md",
  "books/demo/setup.yaml.md",
  "books/demo/config.yaml.md",
  "books/demo/print.yaml.md",
  "books/demo/setup.yaml.md.md",
  "books/demo/config.yaml",
  "books/demo/print.yaml",
];

test("原稿のIDはURLのパスと往復する", () => {
  for (const id of ids) {
    const route: AppRoute = { page: "manuscript", id };
    assert.deepEqual(parseAppRoute(appRoutePath(route)), route, id);
  }
  assert.equal(appRoutePath({ page: "manuscript", id: "articles/hello.md" }), "/articles/hello");
  assert.equal(
    appRoutePath({ page: "manuscript", id: "books/demo/intro.md" }),
    "/books/demo/intro",
  );
  assert.equal(
    appRoutePath({ page: "manuscript", id: "books/demo/config.yaml" }),
    "/books/demo/config.yaml",
  );
});

test("ダッシュボードと設定のパスを読み取り、末尾のスラッシュを無視する", () => {
  assert.deepEqual(parseAppRoute("/"), { page: "dashboard" });
  assert.deepEqual(parseAppRoute("/settings"), { page: "settings" });
  assert.deepEqual(parseAppRoute("/settings/"), { page: "settings" });
  assert.deepEqual(parseAppRoute("/articles/hello/"), {
    page: "manuscript",
    id: "articles/hello.md",
  });
  assert.equal(appRoutePath({ page: "dashboard" }), "/");
  assert.equal(appRoutePath({ page: "settings" }), "/settings");
});

test("画面ではないパスや原稿として不正なパスは読み取らない", () => {
  for (const path of [
    "/articles",
    "/articles/a/b",
    "/articles/a.yaml",
    "/books",
    "/books/demo",
    "/books/demo/a/b",
    "/books//intro",
    "/books/../intro/x",
    "/books/demo/%2e%2e",
    "/articles/a%2Fb",
    "/articles/%E0%A4%A",
    "/api/library",
    "/manuscripts/articles/a.png",
    "/settings/x",
    "/unknown",
  ])
    assert.equal(parseAppRoute(path), null, path);
});
