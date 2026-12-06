import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";

async function library(page: Page) {
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: [
          "articles/login.md",
          "articles/cooking.md",
          "books/demo/config.yaml",
          "books/demo/intro.md",
        ],
        articleTitles: {
          "articles/login.md": "安全なログインの実装",
          "articles/cooking.md": "朝食のレシピ",
        },
        bookTitles: { demo: "認証の本" },
        zenn: "/preview",
      },
    }),
  );
  await page.route("**/api/source?*", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({
      body:
        id === "articles/cooking.md"
          ? "卵と牛乳でパンケーキを作ります。"
          : "二段階認証とパスキーでアカウントの乗っ取りを防ぎます。",
    });
  });
  await page.goto("/");
}

test("意味検索は文字一致しない原稿を関連順で表示し、入力変更で通常検索に戻る", async ({ page }) => {
  await library(page);
  let modelStarts = 0;
  await page.route("**/assets/semantic.worker-*.js", (route) => {
    modelStarts++;
    return route.fulfill({
      contentType: "text/javascript",
      body: `self.onmessage = ({data}) => {
      if (!data.documents.every(d => d.sources.length && d.title)) { self.postMessage({error: 'missing source'}); return; }
      self.postMessage({ids: data.documents.map(d => d.id).reverse()});
    };`,
    });
  });
  await page.getByRole("tab", { name: /^記事/ }).click();
  const search = page.getByRole("textbox", { name: "記事・本を検索" });
  await search.fill("他人に使われないようにする");
  await expect(page.locator("[data-dashboard-id]")).toHaveCount(0);
  expect(modelStarts).toBe(0);
  await search.press("Enter");
  await expect(page.getByText("意味の近い順", { exact: false })).toBeVisible();
  expect(modelStarts).toBe(1);
  await expect(page.locator("[data-dashboard-id] h2")).toHaveText([
    "朝食のレシピ",
    "安全なログインの実装",
  ]);
  await search.fill("ログイン");
  await expect(page.locator("[data-dashboard-id] h2")).toHaveText(["安全なログインの実装"]);
  await expect(page.getByText("意味の近い順", { exact: false })).toHaveCount(0);
});

test("モデルの失敗時も通常検索を使え、タブ変更で進行中の検索をキャンセルする", async ({ page }) => {
  await library(page);
  await page.route("**/assets/semantic.worker-*.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `self.onmessage = () => self.postMessage({error: 'モデルを取得できません'});`,
    }),
  );
  const search = page.getByRole("textbox", { name: "記事・本を検索" });
  await search.fill("認証");
  await page.getByRole("button", { name: "意味検索", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("モデルを取得できません");
  await expect(page.locator("[data-dashboard-id] h2")).toHaveText(["認証の本"]);
  await page.unroute("**/assets/semantic.worker-*.js");
  await page.route("**/assets/semantic.worker-*.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `self.onmessage = ({data}) => {
      if (data.documents[0].sources.length !== 2) {self.postMessage({error: 'missing book chapter'}); return;}
      self.postMessage({progress: 'テスト中'});
    };`,
    }),
  );
  await page.getByRole("button", { name: "意味検索", exact: true }).click();
  await expect(page.getByText("テスト中", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /^記事/ }).click();
  await expect(page.getByText("テスト中", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "キャンセル", exact: true })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("実モデルが日本語の言い換えを検索し、原稿を外部送信しない", async ({ page }) => {
  test.skip(
    process.env.SEMANTIC_MODEL_SMOKE !== "1",
    "Downloads the embedding model; opt in explicitly.",
  );
  test.setTimeout(300_000);
  await library(page);
  const external: { url: string; method: string; body: string | null }[] = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).origin !== new URL(page.url()).origin &&
      !request.url().startsWith("blob:")
    )
      external.push({ url: request.url(), method: request.method(), body: request.postData() });
  });
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.getByRole("textbox", { name: "記事・本を検索" }).fill("他人に使われないようにする");
  await page.getByRole("button", { name: "意味検索", exact: true }).click();
  await expect(page.getByText("意味の近い順", { exact: false })).toBeVisible({ timeout: 240_000 });
  await expect(page.locator("[data-dashboard-id] h2").first()).toHaveText("安全なログインの実装");
  expect(external.length).toBeGreaterThan(0);
  expect(
    external.every(
      (request) =>
        request.method === "GET" &&
        request.body === null &&
        !request.url.includes(encodeURIComponent("他人")),
    ),
  ).toBe(true);
});
