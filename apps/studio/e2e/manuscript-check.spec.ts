import { test, expect } from "@playwright/test";

for (const online of [false, true]) {
  test(`${online ? "オンライン" : "ローカル"}版でCRLF原稿の指摘位置を正しく選択する`, async ({
    page,
  }) => {
    if (online) {
      await page.route("**/api/session", (route) =>
        route.fulfill({
          json: { online: true, login: "author", repo: "author/manuscripts", branch: "main" },
        }),
      );
    }
    await page.route("**/api/source?**", (route) => {
      if (new URL(route.request().url()).searchParams.get("id") === "books/demo/intro.md")
        return route.fulfill({ body: "# Heading\r\n\r\n* item\r\n", contentType: "text/plain" });
      return route.continue();
    });
    await page.goto("/");
    await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
    const chapter = page.locator('[data-id="books/demo/intro.md"]');
    await page.locator("details").filter({ has: chapter }).locator("summary").click();
    await chapter.click();
    await page.getByRole("button", { name: "原稿チェック", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "原稿チェック", exact: true });
    await expect(dialog.getByText("MD004", { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole("button", { name: "3 行 1 列", exact: true }).click();
    await expect(page.locator("#source")).toHaveValue("# Heading\n\n* item\n");
    await expect
      .poll(() =>
        page
          .locator("#source")
          .evaluate((node) => (node as unknown as { selectionStart: number }).selectionStart),
      )
      .toBe(11);
  });

  for (const enabled of [
    { markdownlint: false, textlint: false },
    { markdownlint: true, textlint: false },
    { markdownlint: false, textlint: true },
  ]) {
    test(`${online ? "オンライン" : "ローカル"}版で導入済みLintだけを利用する ${JSON.stringify(enabled)}`, async ({
      page,
    }) => {
      if (online) {
        await page.route("**/api/session", (route) =>
          route.fulfill({
            json: { online: true, login: "author", repo: "author/manuscripts", branch: "main" },
          }),
        );
      }
      await page.route("**/api/library", (route) =>
        route.fulfill({
          json: {
            files: ["books/demo/config.yaml", "books/demo/intro.md"],
            online,
            zenn: "",
            lint: enabled,
          },
        }),
      );
      await page.goto("/");
      await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
      const chapter = page.locator('[data-id="books/demo/intro.md"]');
      await page.locator("details").filter({ has: chapter }).locator("summary").click();
      await chapter.click();
      const check = page.getByRole("button", { name: "原稿チェック", exact: true });
      if (!enabled.markdownlint && !enabled.textlint) {
        await expect(check).toBeDisabled();
        return;
      }
      await page.locator("#source-mode").click();
      await page.locator("#source").fill("# 検査\n\nGithubを使います。\n\n* 項目\n");
      await check.click();
      const dialog = page.getByRole("dialog", { name: "原稿チェック", exact: true });
      await expect(dialog.getByRole("status")).not.toContainText("チェック中", { timeout: 20_000 });
      await expect(dialog.getByText("MD004", { exact: true })).toHaveCount(
        enabled.markdownlint ? 1 : 0,
      );
      await expect(dialog.getByText("prh", { exact: true })).toHaveCount(enabled.textlint ? 1 : 0);
      await expect(
        dialog.getByLabel("表示する指摘").locator('option[value="MarkdownLint"]'),
      ).toHaveCount(enabled.markdownlint ? 1 : 0);
      await expect(
        dialog.getByLabel("表示する指摘").locator('option[value="Textlint"]'),
      ).toHaveCount(enabled.textlint ? 1 : 0);
    });
  }

  test(`${online ? "オンライン" : "ローカル"}版で未保存の原稿を検査し、指摘箇所と AI 校正を開ける`, async ({
    page,
  }) => {
    if (online) {
      await page.route("**/api/session", (route) =>
        route.fulfill({
          json: { online: true, login: "author", repo: "author/manuscripts", branch: "main" },
        }),
      );
      await page.route("**/api/library", (route) =>
        route.fulfill({
          json: {
            files: ["books/demo/config.yaml", "books/demo/intro.md"],
            online: true,
            zenn: "",
            pdf: true,
            lint: { markdownlint: true, textlint: true },
          },
        }),
      );
      await page.route("**/api/writing-keys", (route) =>
        route.fulfill({ json: { anthropic: false, openai: false } }),
      );
    }
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
    const chapter = page.locator('[data-id="books/demo/intro.md"]');
    await page.locator("details").filter({ has: chapter }).locator("summary").click();
    await chapter.click();
    await page.locator("#source-mode").click();
    const source =
      "---\ntitle: 検査\n---\n# 検証\n\nGithubを使います。この設定は効きます。\n\n* 項目\n\n```text\nGithubは効く\n```\n\n`Githubは効く`\n";
    await page.locator("#source").fill(source);
    await page.getByRole("button", { name: "原稿チェック", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "原稿チェック", exact: true });
    await expect(dialog.getByRole("status")).not.toContainText("チェック中", { timeout: 20_000 });
    await expect(dialog.getByText("ai-words-ja/no-ai-words", { exact: true })).toBeVisible({
      timeout: 3_000,
    });
    await expect(dialog.getByText("prh", { exact: true })).toHaveCount(1);
    await expect(dialog.getByText("MD004", { exact: true })).toBeVisible();
    await dialog.getByLabel("表示する指摘").selectOption("MarkdownLint");
    await expect(dialog.getByText("prh", { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "8 行 1 列", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("#source")).toHaveValue(source);
    await expect
      .poll(() =>
        page
          .locator("#source")
          .evaluate((node) => (node as unknown as { selectionStart: number }).selectionStart),
      )
      .toBe(source.indexOf("* 項目"));
    await page.getByRole("button", { name: "原稿チェック", exact: true }).click();
    await dialog.getByRole("button", { name: "yomiyasu・tsuzuri で AI 校正" }).click();
    const ai = page.getByRole("dialog", { name: "AI 執筆補助", exact: true });
    await expect(ai).toBeVisible();
    await expect(ai.getByLabel("依頼内容")).toHaveValue("review");
    expect(errors).toEqual([]);
  });
}
