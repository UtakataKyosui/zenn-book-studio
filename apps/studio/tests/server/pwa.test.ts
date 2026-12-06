import { expect, test } from "vite-plus/test";
import {
  isBuiltAsset,
  isEditorAsset,
  isTypstAsset,
  privateNavigation,
  staticPageNavigation,
} from "../../src/server/pwa.ts";

const origin = "https://studio.example";
const navigation = (path: string) => {
  const url = new URL(path, origin);
  return privateNavigation.test(url.pathname + url.search);
};
const match = (path: string, base = origin) => {
  const url = new URL(path, base);
  const route = { url, sameOrigin: url.origin === origin };
  return [isBuiltAsset, isTypstAsset, isEditorAsset].filter((f) => f(route)).length;
};
const privatePaths = [
  "/api",
  "/api/library",
  "/api/source?id=books/demo/intro.md",
  "/auth/login",
  "/auth/callback?code=x&state=y",
  "/auth/logout",
  "/preview/books/demo/intro",
  "/images/a.png",
  "/manuscripts/books/demo/a.png",
];

test("ログイン・原稿リポジトリ・OAuthの経路へは保存済みの画面で遷移しない", () => {
  for (const path of privatePaths) expect(navigation(path), path).toBe(true);
  for (const path of [
    "/",
    "/?repo=x",
    "/apiary",
    "/imagesfoo",
    "/articles/hello",
    "/books/demo/intro",
    "/books/demo/config.yaml",
    "/settings",
  ])
    expect(navigation(path), path).toBe(false);
});

test("利用規約とプライバシーポリシーへは保存済みの画面で遷移しない", () => {
  const isStaticPage = (path: string) => {
    const url = new URL(path, origin);
    return staticPageNavigation.test(url.pathname + url.search);
  };
  for (const path of ["/terms", "/privacy", "/terms.html", "/privacy.html", "/terms?x=1"])
    expect(isStaticPage(path), path).toBe(true);
  for (const path of ["/", "/termsfoo", "/privacy/x", "/manuscripts/terms"])
    expect(isStaticPage(path), path).toBe(false);
});

test("非公開の経路と別オリジンの要求を実行時キャッシュに入れない", () => {
  for (const path of privatePaths) expect(match(path), path).toBe(0);
  expect(match("/assets/index-abc.js", "http://127.0.0.1:4311")).toBe(0);
  expect(match("/")).toBe(0);
});

test("ハッシュ付きの成果物・組版エンジン・エディタのファイルを実行時キャッシュに入れる", () => {
  expect(isBuiltAsset({ url: new URL("/assets/cpp-x.js", origin), sameOrigin: true })).toBe(true);
  expect(
    isTypstAsset({
      url: new URL("/vendor/typst/v0.7.0-noto2.003/compiler.0.bin", origin),
      sameOrigin: true,
    }),
  ).toBe(true);
  expect(
    isEditorAsset({ url: new URL("/vendor/vditor/dist/index.css", origin), sameOrigin: true }),
  ).toBe(true);
});
