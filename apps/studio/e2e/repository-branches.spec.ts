import { test, expect } from "@playwright/test";

for (const local of [false, true]) {
  test(`${local ? "ローカル" : "オンライン"}版でリモートブランチを選び、リポジトリ変更時は選択をリセットする`, async ({
    page,
  }) => {
    let selected: { repo: string; branch: string } | null = null;
    await page.route("**/api/session", (route) =>
      route.fulfill({
        json: {
          online: !local,
          local,
          login: "author",
          repo: selected?.repo ?? null,
          branch: selected?.branch ?? null,
        },
      }),
    );
    await page.route("**/api/repositories?**", (route) =>
      route.fulfill({
        json: {
          repositories: [
            { fullName: "author/first", description: null, private: true, defaultBranch: "main" },
            { fullName: "author/second", description: null, private: true, defaultBranch: "main" },
          ],
          nextPage: null,
        },
      }),
    );
    await page.route("**/api/branches?**", (route) =>
      route.fulfill({ json: { branches: ["main", "feature/draft"], nextPage: null } }),
    );
    await page.route("**/api/repository", (route) => {
      selected = route.request().postDataJSON();
      return route.fulfill({ body: "リポジトリを開きました" });
    });
    await page.route("**/api/library", (route) =>
      route.fulfill({ json: { files: [], online: !local, zenn: "" } }),
    );
    await page.goto("/");
    await page.getByRole("button", { name: /author\/first/ }).click();
    const branch = page.getByLabel("使用するリモートブランチ", { exact: true });
    await expect(branch.locator('option[value="feature/draft"]')).toHaveCount(1);
    await branch.selectOption("feature/draft");
    await page.getByRole("button", { name: /author\/second/ }).click();
    await expect(branch).toHaveValue("");
    await branch.selectOption("feature/draft");
    await page.getByRole("button", { name: "開く", exact: true }).click();
    await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
    expect(selected).toEqual({ repo: "author/second", branch: "feature/draft" });
  });
}

for (const local of [false, true]) {
  test(`${local ? "ローカル" : "オンライン"}版で article/・book/ の新しいブランチを作成元から作って開く`, async ({
    page,
  }) => {
    let selected: Record<string, unknown> | null = null;
    await page.route("**/api/session", (route) =>
      route.fulfill({
        json: {
          online: !local,
          local,
          login: "author",
          repo: (selected?.repo as string) ?? null,
          branch: (selected?.branch as string) ?? null,
        },
      }),
    );
    await page.route("**/api/repositories?**", (route) =>
      route.fulfill({
        json: {
          repositories: [
            { fullName: "author/first", description: null, private: true, defaultBranch: "main" },
          ],
          nextPage: null,
        },
      }),
    );
    await page.route("**/api/branches?**", (route) =>
      route.fulfill({ json: { branches: ["main", "book/draft"], nextPage: null } }),
    );
    await page.route("**/api/repository", (route) => {
      selected = route.request().postDataJSON();
      return route.fulfill({ body: "リポジトリを開きました" });
    });
    await page.route("**/api/library", (route) =>
      route.fulfill({ json: { files: [], online: !local, zenn: "" } }),
    );
    await page.goto("/");
    await page.getByRole("button", { name: /author\/first/ }).click();
    await page.getByRole("checkbox", { name: /新しいブランチを作って開く/ }).check();
    // The existing branch becomes the starting point of the new one.
    await page.getByLabel("作成元のブランチ", { exact: true }).selectOption("book/draft");
    await page.getByLabel("種類").selectOption("book/");
    const name = page.getByLabel("名前", { exact: true });
    const submit = page.getByRole("button", { name: "ブランチを作成して開く" });
    await expect(submit).toBeDisabled();
    await name.fill("bad name");
    await expect(page.getByText(/使えない文字が含まれています/)).toBeVisible();
    await expect(submit).toBeDisabled();
    await name.fill("typescript-guide/chapter-2");
    await expect(
      page.getByText("「book/typescript-guide/chapter-2」を GitHub に作成してから開きます。"),
    ).toBeVisible();
    await submit.click();
    await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
    expect(selected).toEqual({
      repo: "author/first",
      branch: "book/typescript-guide/chapter-2",
      create: true,
      base: "book/draft",
    });
  });
}
