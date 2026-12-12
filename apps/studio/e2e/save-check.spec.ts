import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";

async function openDraft(
  page: Page,
  online: boolean,
  savedKey = online,
  workersAi = false,
  settings: { autofix?: boolean; terms?: string[] } = {},
) {
  // These tests are about what the dialog reports, so saving does not fix the findings unless asked.
  await page.addInitScript(
    ([autofix, terms, suffix]) => {
      const storage = (
        globalThis as unknown as {
          localStorage: Record<string, unknown> & {
            setItem(key: string, value: string): void;
          };
        }
      ).localStorage;
      if (autofix !== "1") storage.setItem("zenn-studio:autofix-on-save" + suffix, "0");
      if (terms) storage.setItem("zenn-studio:wrap-terms" + suffix, terms);
    },
    [
      settings.autofix ? "1" : "0",
      settings.terms ? JSON.stringify(settings.terms) : "",
      online ? ":123" : "",
    ],
  );
  let stored = "---\ntitle: 検査\n---\n# 検証\n\n元の本文です。\n";
  const writes: string[] = [];
  const reviews: Record<string, unknown>[] = [];
  if (online) {
    await page.route("**/api/session", (route) =>
      route.fulfill({
        json: {
          online: true,
          login: "author",
          userId: 123,
          repo: "author/manuscripts",
          branch: "main",
        },
      }),
    );
  }
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: ["books/demo/config.yaml", "books/demo/intro.md"],
        online,
        zenn: "",
        lint: { markdownlint: true, textlint: true },
      },
    }),
  );
  await page.route("**/api/style-guide", (route) =>
    route.fulfill({ json: { available: false, length: 0, truncated: false } }),
  );
  await page.route("**/api/writing-keys", (route) =>
    route.fulfill({ json: { anthropic: savedKey, openai: false, workersAi } }),
  );
  await page.route("**/api/source?**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("id") !== "books/demo/intro.md")
      return route.fallback();
    if (route.request().method() === "PUT") {
      stored = route.request().postDataJSON().source;
      writes.push(stored);
      return route.fulfill({ body: "保存しました" });
    }
    return route.fulfill({ body: stored });
  });
  await page.route("**/api/writing-assist", async (route) => {
    const input = route.request().postDataJSON();
    reviews.push(input);
    await route.fulfill({
      json: {
        findings: input.body.includes("冗長な本文")
          ? [
              {
                quote: "冗長な本文です。",
                reason: "tsuzuri: 前の文と役割が重なっています。",
                suggestion: "本文です。",
                severity: "medium",
                needsVerification: false,
              },
            ]
          : [],
      },
    });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  const chapter = page.locator('[data-id="books/demo/intro.md"]');
  await chapter.click();
  await page.locator("#source-mode").click();
  await page
    .locator("#source")
    .fill("---\ntitle: 検査\n---\n# 検証\n\n冗長な本文です。\n\n* 項目\n");
  return { writes, reviews };
}

for (const online of [false, true]) {
  test(`${online ? "オンライン" : "ローカル"}版はLintとAIの指摘を確認してから保存する`, async ({
    page,
  }) => {
    const { writes, reviews } = await openDraft(page, online);
    await page.locator("#save").click();
    const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
    await expect(dialog.getByRole("region", { name: "保存前のLint" })).toContainText("MD004", {
      timeout: 20_000,
    });
    // The AI review is opt-in: nothing is sent until the writer asks for it.
    expect(reviews).toHaveLength(0);
    await dialog.getByRole("button", { name: "AI で校正してから保存", exact: true }).click();
    if (!online) {
      await dialog.getByLabel("Claude Console の API キー").fill("test-key");
      await dialog
        .getByRole("button", { name: "yomiyasu・tsuzuriでチェック", exact: true })
        .click();
    }
    await expect(dialog.getByRole("list", { name: "校正の指摘" })).toContainText("tsuzuri");
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({
      task: "review",
      body: "# 検証\n\n冗長な本文です。\n\n* 項目\n",
    });
    expect(writes).toHaveLength(0);
    await dialog.getByRole("button", { name: "確認して保存", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("冗長な本文です。");
  });
}

test("保存前チェックを閉じると未保存のまま戻り、Lintを確認してすぐ保存できる", async ({ page }) => {
  const { writes, reviews } = await openDraft(page, false, false);
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  expect(writes).toHaveLength(0);
  await expect(page.locator("#source")).toHaveValue(/冗長な本文/);
  await expect(page.getByTestId("save-state")).toHaveText("未保存の変更");
  await page.keyboard.press("Control+s");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(reviews).toHaveLength(0);
  expect(writes).toHaveLength(1);
  await expect(page.getByTestId("save-state")).toContainText("に保存済み");
});

test("保存のたびにAI校正を開く設定を覚え、修正案を反映した本文を次の保存時に再チェックする", async ({
  page,
}) => {
  const { writes, reviews } = await openDraft(page, true);
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await dialog.getByRole("checkbox", { name: "保存のたびに AI 校正を開く" }).check();
  await dialog.getByRole("button", { name: "AI で校正してから保存", exact: true }).click();
  await dialog.getByRole("button", { name: "この修正案を本文に反映", exact: true }).click();
  // One review fix keeps the check open, so the next finding can be applied too.
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "この修正案を本文に反映" })).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator("#save").click();
  // The remembered choice opens the AI review directly.
  await expect(dialog.getByText("指摘なし", { exact: true })).toBeVisible();
  expect(reviews).toHaveLength(2);
  expect(reviews[1].body).not.toContain("冗長な本文");
  await dialog.getByRole("button", { name: "確認して保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("覚えた Workers AI のモデルで、キーなしのまま保存前の AI 校正を自動で開く", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("zenn-studio:writing-model:123", "workers-ai/@cf/openai/gpt-oss-120b");
    localStorage.setItem("zenn-studio:ai-check-on-save:123", "1");
  });
  const { writes, reviews } = await openDraft(page, true, false, true);
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByRole("list", { name: "校正の指摘" })).toContainText("tsuzuri", {
    timeout: 20_000,
  });
  expect(reviews).toHaveLength(1);
  expect(reviews[0]).toMatchObject({ model: "workers-ai/@cf/openai/gpt-oss-120b" });
  expect(reviews[0]).not.toHaveProperty("apiKey");
  expect(writes).toHaveLength(0);
});

test("覚えた Workers AI のモデルは、使えない環境では Claude に戻し、自動では送らない", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("zenn-studio:writing-model:123", "workers-ai/@cf/openai/gpt-oss-120b");
    localStorage.setItem("zenn-studio:ai-check-on-save:123", "1");
  });
  const { reviews } = await openDraft(page, true, false, false);
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByLabel("モデル")).toHaveValue("anthropic/claude-sonnet-5-5");
  await expect(dialog.getByLabel("Claude Console の API キー")).toBeVisible();
  expect(reviews).toHaveLength(0);
});

test("選んだモデルを覚えて、次に開いたときも選んだままにする", async ({ page }) => {
  await openDraft(page, true, false, true);
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  await expect(dialog.getByLabel("モデル")).toHaveValue("workers-ai/@cf/openai/gpt-oss-120b");
  await dialog.getByLabel("モデル").selectOption("workers-ai/@cf/zai-org/glm-4.7-flash");
  // Reloading reopens the same chapter from the URL.
  await page.reload();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  await expect(page.getByRole("dialog", { name: "AI 執筆補助" }).getByLabel("モデル")).toHaveValue(
    "workers-ai/@cf/zai-org/glm-4.7-flash",
  );
});

test("AIチェックや保存に失敗しても原稿を失わず、明示的な省略と再試行ができる", async ({ page }) => {
  const { writes } = await openDraft(page, true);
  await page.route("**/api/writing-assist", (route) =>
    route.fulfill({ status: 502, body: "AIチェックに失敗しました" }),
  );
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await dialog.getByRole("button", { name: "AI で校正してから保存", exact: true }).click();
  await expect(dialog.getByText("AIチェックに失敗しました", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
  let failedSave = false;
  await page.route("**/api/source?**", (route) => {
    if (route.request().method() === "PUT" && !failedSave) {
      failedSave = true;
      return route.fulfill({ status: 409, body: "保存の競合を確認してください" });
    }
    return route.fallback();
  });
  await dialog.getByRole("button", { name: "AI 校正せずに保存", exact: true }).click();
  await expect(dialog.getByText("保存の競合を確認してください", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
  await dialog.getByRole("button", { name: "AI 校正せずに保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("保存を伴うプレビューは保存前チェックを確認として使い、保存してから表示する", async ({
  page,
}) => {
  const { writes } = await openDraft(page, false);
  // The Zenn CLI preview is another origin. Without one, its frame would load the app itself.
  await page.route("**/books/demo/intro", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Zennプレビュー</p>" }),
  );
  await page.locator("#web").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await expect(page.getByRole("dialog", { name: "Zennプレビュー", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "保存して表示", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Zennプレビュー", exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("プレビューチャンクが取得できなくても原稿を保持し、更新方法を案内する", async ({ page }) => {
  const { writes } = await openDraft(page, true, false);
  await page.route("**/assets/browser-preview-*.js", (route) =>
    route.fulfill({ status: 404, body: "Not found" }),
  );
  await page.route("**/api/preview?**", (route) =>
    route.fulfill({ json: { id: "books/demo/intro.md", source: "# 検証\n\n本文です。" } }),
  );
  await page.locator("#web").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存して表示", exact: true })
    .click();
  await expect(page.locator("#status")).toContainText("プレビュー用ファイルを読み込めませんでした");
  await expect(page.locator("#source")).toHaveValue(/冗長な本文/);
  expect(writes).toHaveLength(1);
  await expect(page.getByRole("dialog", { name: "Zennプレビュー", exact: true })).toHaveCount(0);
});

test("保存すると、Lint が直せる指摘と登録した語を自動で直し、その内容を保存前チェックに示す", async ({
  page,
}) => {
  const { writes } = await openDraft(page, false, false, false, {
    autofix: true,
    terms: ["Agentic Coding"],
  });
  await page
    .locator("#source")
    .fill(
      "---\ntitle: 検査\n---\n# 検証\n\nGithubでAgentic Codingを使います。\n\n:::details Agentic Coding\n補足です。\n:::\n\n* 項目\n",
    );
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByTestId("auto-fixed")).toContainText("語の囲み 1 件");
  await expect(dialog.getByTestId("auto-fixed")).toContainText("Lint の自動修正");
  await expect(dialog.getByRole("region", { name: "保存前のLint" })).toContainText(
    "指摘はありません",
    {
      timeout: 20_000,
    },
  );
  expect(writes).toHaveLength(0);
  await expect(page.locator("#source")).toHaveValue(/GitHubで `Agentic Coding` を使います。/);
  await expect(page.locator("#source")).toHaveValue(/- 項目/);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toContain("GitHubで `Agentic Coding` を使います。");
  expect(writes[0]).toContain("- 項目");
  // The title of a details block is shown as plain text, so the term there is left alone.
  expect(writes[0]).toContain(":::details Agentic Coding\n");
});

test("Ctrl+Sは自動修正せずに、Ctrl+Shift+Sは自動修正と語の囲みをして保存する", async ({ page }) => {
  const { writes } = await openDraft(page, false, false, false, {
    autofix: true,
    terms: ["Agentic Coding"],
  });
  const body = "---\ntitle: 検査\n---\n# 検証\n\nGithubでAgentic Codingを使います。\n\n* 項目\n";
  await page.locator("#source").fill(body);
  await page.keyboard.press("Control+s");
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByRole("region", { name: "保存前のLint" })).toContainText("MD004", {
    timeout: 20_000,
  });
  await expect(dialog.getByTestId("auto-fixed")).toHaveCount(0);
  await expect(page.locator("#source")).toHaveValue(/\* 項目/);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Control+Shift+s");
  await expect(dialog.getByTestId("auto-fixed")).toContainText("Lint の自動修正");
  await expect(page.locator("#source")).toHaveValue(/GitHubで `Agentic Coding` を使います。/);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("自動修正を無効にして語も登録していなければ、原稿を書き換えずに指摘だけ示す", async ({
  page,
}) => {
  const { writes } = await openDraft(page, false, false);
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByRole("region", { name: "保存前のLint" })).toContainText("MD004", {
    timeout: 20_000,
  });
  await expect(dialog.getByTestId("auto-fixed")).toHaveCount(0);
  await expect(page.locator("#source")).toHaveValue(/\* 項目/);
  expect(writes).toHaveLength(0);
});

test("保存前チェックの「次から Lint のチェックを表示しない」を選ぶと、次の保存から確認なしで保存する", async ({
  page,
}) => {
  const { writes } = await openDraft(page, false, false, false);
  await page.locator("#source").fill("---\ntitle: 検査\n---\n# 検証\n\n一回目です。\n");
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await dialog.getByRole("checkbox", { name: /次から Lint のチェックを表示しない/ }).check();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await page.locator("#source").fill("---\ntitle: 検査\n---\n# 検証\n\n二回目です。\n");
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(writes).toHaveLength(2);
  await expect(dialog).toHaveCount(0);
});

test("設定ページでLint のチェックとAI校正の表示を別々に切り替えられる", async ({ page }) => {
  const { writes } = await openDraft(page, false, false, false);
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const check = page.getByLabel("保存前の Lint チェックを表示する");
  await expect(check).toBeChecked();
  await check.uncheck();
  const writing = page.getByRole("region", { name: "執筆時設定" });
  await writing.getByRole("button", { name: "保存", exact: true }).click();
  await expect(writing.getByRole("status")).toHaveText("保存しました");
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page.locator("#source").fill("---\ntitle: 検査\n---\n# 検証\n\n本文です。\n");
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(writes).toHaveLength(1);
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByLabel("保存前の Lint チェックを表示する").check();
  await writing.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page.locator("#source").fill("---\ntitle: 検査\n---\n# 検証\n\n本文です。再び。\n");
  await page.locator("#save").click();
  await expect(page.getByRole("dialog", { name: "保存前チェック", exact: true })).toBeVisible();
});

test("Lint のチェックを表示しなくても、AI校正を開く設定ならAI校正の画面が開く", async ({
  page,
}) => {
  const { writes } = await openDraft(page, false, false, false);
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByLabel("保存前の Lint チェックを表示する").uncheck();
  await page.getByLabel("保存のたびに AI 校正を開く").check();
  const writing = page.getByRole("region", { name: "執筆時設定" });
  await writing.getByRole("button", { name: "保存", exact: true }).click();
  await expect(writing.getByRole("status")).toHaveText("保存しました");
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page.locator("#source").fill("---\ntitle: 検査\n---\n# 検証\n\n本文です。\n");
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByRole("region", { name: "保存前のLint" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "yomiyasu・tsuzuriでチェック" })).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("設定ページで登録した語を覚え、保存のたびに囲む", async ({ page }) => {
  const { writes } = await openDraft(page, false, false, false, { autofix: false });
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const terms = page.getByLabel("保存時にバッククォートで囲む語");
  await terms.fill("Agentic Coding\n\nMCP\n`無効`\nMCP");
  await expect(page.getByLabel("「保存」ボタンでも Lint の指摘を自動で修正する")).not.toBeChecked();
  const writing = page.getByRole("region", { name: "執筆時設定" });
  await writing.getByRole("button", { name: "保存", exact: true }).click();
  await expect(writing.getByRole("status")).toHaveText("保存しました");
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await expect(page.getByLabel("保存時にバッククォートで囲む語")).toHaveValue(
    "Agentic Coding\nMCP",
  );
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page
    .locator("#source")
    .fill("---\ntitle: 検査\n---\n# 検証\n\nMCPとAgentic Codingの話です。\n");
  await page.locator("#save").click();
  const dialog = page.getByRole("dialog", { name: "保存前チェック", exact: true });
  await expect(dialog.getByTestId("auto-fixed")).toContainText("語の囲み 2 件");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes[0]).toMatch(/`MCP`.*`Agentic Coding`/);
});
