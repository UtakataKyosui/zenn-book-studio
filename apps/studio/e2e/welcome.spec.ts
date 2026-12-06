import { test, expect, type Page } from "@playwright/test";

// e2e is type-checked without the DOM library; these are the browser values the test reads.
interface Browser {
  document: { documentElement: { scrollWidth: number; clientWidth: number } };
}

async function openWelcome(page: Page) {
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { online: true, login: null, repo: null, branch: null } }),
  );
  await page.goto("/");
  await expect(page.getByRole("link", { name: "GitHubでログイン" })).toBeVisible();
}

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => {
    const { documentElement } = (globalThis as unknown as Browser).document;
    return documentElement.scrollWidth - documentElement.clientWidth;
  });

test("未ログインの画面に機能・権限・各種リンクを表示する", async ({ page }) => {
  await openWelcome(page);
  const features = page.getByRole("region", { name: "できること" });
  for (const name of ["AI執筆補助・校正", "原稿チェック", "意味検索", "PWA"])
    await expect(features.getByRole("heading", { name })).toBeVisible();
  await expect(features.getByRole("img")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "GitHubの権限と、トークンの扱い" })).toContainText(
    "暗号化したCookie",
  );

  const footer = page.getByRole("navigation", { name: "フッター" });
  await expect(footer.getByRole("link", { name: "利用規約" })).toHaveAttribute("href", "/terms");
  await expect(footer.getByRole("link", { name: "プライバシーポリシー" })).toHaveAttribute(
    "href",
    "/privacy",
  );
  const repository = "https://github.com/UtakataKyosui/zenn-book-studio";
  await expect(footer.getByRole("link", { name: "GitHubリポジトリ" })).toHaveAttribute(
    "href",
    repository,
  );
  await expect(footer.getByRole("link", { name: /Issue/ })).toHaveAttribute(
    "href",
    repository + "/issues",
  );
  await expect(footer.getByRole("link", { name: /ローカル版/ })).toHaveAttribute(
    "href",
    /apps\/studio\/README\.md/,
  );
  // 画像は <base href="/manuscripts/"> の影響を受けない絶対パスで配信する。
  for (const image of await features.getByRole("img").all()) {
    const src = await image.getAttribute("src");
    expect(src).toMatch(/^\/screenshots\//);
    expect((await page.request.get(src!)).status()).toBe(200);
  }
});

test("ログインせずに利用規約とプライバシーポリシーを開ける", async ({ page }) => {
  await openWelcome(page);
  const footer = page.getByRole("navigation", { name: "フッター" });
  await footer.getByRole("link", { name: "利用規約" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { level: 1, name: "利用規約" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "3. AI の利用料" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "関連ページ" })
    .first()
    .getByRole("link", { name: "プライバシーポリシー" })
    .click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "プライバシーポリシー" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "4. ブラウザ内で処理するもの" })).toBeVisible();
  await page.getByRole("link", { name: "原稿スタジオへ戻る" }).first().click();
  await expect(page).toHaveURL(/\/$/);
});

test.describe("モバイル幅", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test("ウェルカム画面で横スクロールが出ない", async ({ page }) => {
    await openWelcome(page);
    await page.getByRole("navigation", { name: "フッター" }).scrollIntoViewIfNeeded();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("利用規約とプライバシーポリシーで横スクロールが出ない", async ({ page }) => {
    for (const path of ["/terms", "/privacy"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(0);
    }
  });
});
