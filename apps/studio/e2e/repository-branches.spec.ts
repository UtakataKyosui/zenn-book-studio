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
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    expect(selected).toEqual({ repo: "author/second", branch: "feature/draft" });
  });
}
