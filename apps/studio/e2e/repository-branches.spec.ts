import { test, expect } from "./fixtures.ts";
import { workspaceHeader, workspaceId } from "../src/shared/workspace.ts";

test("別タブでブランチを切り替えても、元の原稿は元の保存先を指定し、競合時は編集を保持する", async ({
  page,
  context,
}) => {
  const session = { online: true, login: "author", repo: "author/manuscripts", branch: "main" };
  const originalWorkspace = workspaceId(session);
  await context.route("**/api/session", (route) => route.fulfill({ json: session }));
  await context.route("**/api/library", (route) =>
    route.fulfill({ json: { files: ["articles/example.md"], online: true, zenn: "" } }),
  );
  await context.route("**/api/repositories?**", (route) =>
    route.fulfill({ json: { repositories: [], nextPage: null } }),
  );
  await context.route("**/api/branches?**", (route) =>
    route.fulfill({ json: { branches: ["main", "draft"], nextPage: null } }),
  );
  await context.route("**/api/repository", (route) => {
    session.branch = route.request().postDataJSON().branch;
    return route.fulfill({ body: "OK" });
  });
  await context.route("**/api/source?**", (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ body: "共通の本文" });
    if (request.headers()[workspaceHeader.toLowerCase()] !== workspaceId(session))
      return route.fulfill({ status: 409, body: "保存先が変わりました" });
    return route.fulfill({ body: "OK" });
  });
  await page.goto("/articles/example");
  await page.locator("#source-mode").click();
  await page.locator("#source").fill("main で編集中");

  const other = await context.newPage();
  await other.goto("/settings");
  other.once("dialog", (dialog) => dialog.accept());
  await other.getByLabel("使用するリモートブランチ", { exact: true }).selectOption("draft");
  await other.getByRole("button", { name: "開く", exact: true }).click();
  await expect(other.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  expect(session.branch).toBe("draft");

  const saving = page.waitForRequest(
    (r) => r.method() === "PUT" && r.url().includes("/api/source?"),
  );
  await page.locator("#save").click();
  expect((await saving).headers()[workspaceHeader.toLowerCase()]).toBe(originalWorkspace);
  await expect(page.locator("#status")).toContainText("保存先が変わりました");
  await expect(page.locator("#source")).toHaveValue("main で編集中");
  await expect(page.getByTestId("save-state")).toHaveText("未保存の変更");
});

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
    await page.getByRole("radio", { name: /新しいブランチを作って開く/ }).check();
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
