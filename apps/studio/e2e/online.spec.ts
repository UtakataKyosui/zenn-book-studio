import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { browserBook } from "@utakatakyosui/zenn-book-core/browser";

test("オンライン版の未ログイン画面にGitHubログインを表示する", async ({ page }) => {
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { online: true, login: null, repo: null, branch: null } }),
  );
  await page.goto("/");
  await expect(page.getByRole("link", { name: "GitHubでログイン" })).toHaveAttribute(
    "href",
    "/auth/login",
  );
  await expect(page.locator("#save")).toHaveCount(0);
});

test("オンライン版でキーを保存し、入力なしで提案を生成した後に削除できる", async ({ page }) => {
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
      },
    }),
  );
  let saved = false;
  await page.route("**/api/writing-keys", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { anthropic: saved, openai: false } });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({
      provider: "anthropic",
      apiKey: saved ? null : "test-key",
    });
    saved = !saved;
    await route.fulfill({ status: 204 });
  });
  await page.route("**/api/style-guide", (route) =>
    route.fulfill({ json: { available: true, length: 4_500, truncated: true } }),
  );
  let reviews = 0;
  await page.route("**/api/writing-assist", async (route) => {
    expect(route.request().postDataJSON()).not.toHaveProperty("apiKey");
    // The second review is sent after opting out of the style guide.
    expect(route.request().postDataJSON().styleGuide).toBe(reviews ? undefined : true);
    expect(route.request().headers().accept).toBe("application/json");
    await route.fulfill({
      json: {
        findings: reviews++
          ? []
          : [
              {
                quote: "Zennの注意書き",
                reason: "表記が揺れています",
                suggestion: "Zenn の注意書き",
                severity: "low",
                needsVerification: true,
              },
            ],
      },
    });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  const chapter = page.locator('[data-id="books/demo/intro.md"]');
  await chapter.click();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  // The online version cannot serve MCP; it explains how to register a local clone instead.
  const guide = dialog.locator("#mcp-guide");
  await expect(guide.getByText("ローカルで利用")).toBeVisible();
  await guide.getByRole("button", { name: /MCP 連携/ }).click();
  await expect(guide.getByText("オンライン版の画面からは MCP 連携を使えません")).toBeVisible();
  await expect(guide.locator("pre")).toHaveText(
    "claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-studio mcp /path/to/manuscripts",
  );
  await guide.getByRole("button", { name: /MCP 連携/ }).click();
  const key = dialog.getByLabel("Claude Console の API キー");
  await key.fill("test-key");
  await dialog.getByRole("button", { name: "このブラウザに保存" }).click();
  await expect(key).toHaveValue("");
  await expect(dialog.getByText("スタイルガイドを適用中")).toBeVisible();
  await expect(dialog.getByText("4,500文字のうち、先頭の4,000文字だけを使います。")).toBeVisible();
  await dialog.getByRole("button", { name: "提案を生成" }).click();
  const finding = dialog.getByRole("list", { name: "校正の指摘" }).getByRole("listitem");
  await expect(finding).toHaveCount(1);
  await expect(finding).toContainText("重要度: 低");
  await expect(finding).toContainText("要確認");
  await expect(finding).toContainText("表記が揺れています");
  await expect(finding).toContainText("修正案: Zenn の注意書き");
  await dialog.getByRole("checkbox", { name: /スタイルガイド.*を使わない/ }).check();
  await expect(dialog.getByText("スタイルガイドを適用中")).toHaveCount(0);
  await dialog.getByRole("button", { name: "提案を生成" }).click();
  await expect(dialog.getByText("指摘なし")).toBeVisible();
  await dialog.getByRole("button", { name: "保存済みキーを削除" }).click();
  await expect(dialog.getByRole("button", { name: "このブラウザに保存" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "提案を生成" })).toBeDisabled();
});

test("ブラウザのWasmで日本語・画像・複数章のPDFを生成し、Zenn記法をプレビューする", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const files: Record<string, string> = {
    "books/demo/config.yaml": "title: ブラウザで作る本\nchapters: [intro, next]\n",
    "books/demo/print.yaml": "size: A5\nauthor: テスト著者\ncolophon: テスト発行元\n",
    "books/demo/intro.md":
      "---\ntitle: はじめに\n---\n\n# 執筆テスト\n\n日本語の本文です。\n\n:::message alert\nZennの注意書き\n:::\n\n![画像](/images/sample.png)\n",
    "books/demo/next.md": "---\ntitle: 続きの章\n---\n\n二つ目の章です。\n",
  };
  const image = await readFile(
    new URL("../node_modules/vditor/dist/images/emoji/b3log.png", import.meta.url),
  );
  const input = browserBook(files, "demo", { cover: true });
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { online: true, login: "author", repo: "author/manuscripts", branch: "main" },
    }),
  );
  await page.route("**/api/library", (route) =>
    route.fulfill({ json: { files: Object.keys(files), online: true, zenn: "", pdf: true } }),
  );
  await page.route("**/api/source?*", (route) =>
    route.fulfill({ body: files[new URL(route.request().url()).searchParams.get("id")!] }),
  );
  await page.route("**/api/book-snapshot?*", (route) =>
    route.fulfill({
      json: {
        source: input.source,
        images: Object.fromEntries(
          Object.values(input.images).map((path) => [path, image.toString("base64")]),
        ),
      },
    }),
  );
  await page.route("**/api/preview?*", (route) =>
    route.fulfill({
      json: {
        id: "books/demo/intro.md",
        source: files["books/demo/intro.md"],
        book: {
          title: "ブラウザで作る本",
          summary: "本の説明",
          chapters: [
            { id: "books/demo/intro.md", title: "はじめに", source: files["books/demo/intro.md"] },
            { id: "books/demo/next.md", title: "続きの章", source: files["books/demo/next.md"] },
          ],
        },
      },
    }),
  );
  await page.route("**/images/sample.png", (route) =>
    route.fulfill({ body: image, contentType: "image/png" }),
  );
  const external: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("http") && !request.url().startsWith("http://127.0.0.1:44310/"))
      external.push(request.url());
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await page.locator("#web").click();
  await expect(page.locator("#status")).toHaveText("Zenn記法プレビュー（オンライン版）");
  await expect(page.frameLocator("#preview").locator("body")).toContainText("Zennの注意書き");
  await expect(page.frameLocator("#preview").locator("img")).toBeVisible();
  const toc = page.getByRole("navigation", { name: "本の目次", exact: true });
  await expect(toc).toContainText("ブラウザで作る本");
  await expect(toc.getByRole("button", { name: "前の章", exact: true })).toBeDisabled();
  await toc.getByRole("button", { name: "次の章", exact: true }).click();
  await expect(page.frameLocator("#preview").locator("body")).toContainText("二つ目の章です。");
  await expect(toc.getByLabel("目次", { exact: true })).toHaveValue("1");
  await expect(toc.getByRole("button", { name: "次の章", exact: true })).toBeDisabled();
  await toc.getByLabel("目次", { exact: true }).selectOption("0");
  await expect(page.frameLocator("#preview").locator("body")).toContainText("Zennの注意書き");
  await page.getByRole("button", { name: "閉じて執筆に戻る" }).click();
  await page.locator("#print").click();
  await expect(page.locator("#status")).toHaveText("技術書典向け 本文PDF", { timeout: 60_000 });
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#download").click();
  const download = await downloadPromise;
  const path = testInfo.outputPath("online.pdf");
  await download.saveAs(path);
  const pdf = await readFile(path);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(10_000);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test("ユーザーが原稿リポジトリを選び、Markdownの変更を保存する", async ({ page }) => {
  await page.route("**/api/repositories?*", (route) =>
    route.fulfill({
      json: {
        repositories: [
          {
            fullName: "author/manuscripts",
            description: "Zenn原稿",
            private: true,
            defaultBranch: "main",
          },
        ],
        nextPage: null,
      },
    }),
  );
  let selected = false;
  let source = "---\ntitle: オンライン記事\n---\n\n本文\n";
  let saved = "";
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        online: true,
        login: "author",
        repo: selected ? "author/manuscripts" : null,
        branch: selected ? "main" : null,
      },
    }),
  );
  await page.route("**/api/repository", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ repo: "author/manuscripts", branch: "" });
    selected = true;
    await route.fulfill({ body: "opened" });
  });
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: { files: ["articles/demo.md"], zenn: "/preview", online: true, pdf: true },
    }),
  );
  await page.route("**/api/source?*", async (route) => {
    if (route.request().method() === "PUT") {
      const data = route.request().postDataJSON();
      expect(data.original).toBe(source);
      saved = source = data.source;
      await route.fulfill({ body: "saved" });
    } else await route.fulfill({ body: source });
  });
  await page.goto("/");
  await page.getByLabel("リポジトリを検索").fill("manuscripts");
  await page.getByRole("button", { name: /author\/manuscripts/ }).click();
  await page.getByRole("button", { name: "開く", exact: true }).click();
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.locator('[data-dashboard-id="articles/demo.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/demo.md");
  // Articles get the same sidebar as books, listing the other articles.
  await expect(page.locator('.manuscript-sidebar [data-id="articles/demo.md"]')).toBeVisible();
  await page.locator("#source-mode").click();
  await page.locator("#source").fill(source + "オンラインで追記\n");
  await expect(page.getByTestId("save-state")).toHaveText("未保存の変更");
  // Without Lint and without the AI review turned on, saving needs no dialog.
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("GitHubに保存しました");
  await expect(page.getByTestId("save-state")).toContainText("に保存済み");
  expect(saved).toContain("オンラインで追記");
});

test("ローカル版の設定モーダルからリポジトリを選び直せる", async ({ page }) => {
  await page.route("**/api/repositories?*", (route) =>
    route.fulfill({
      json: {
        repositories: [
          {
            fullName: "author/zenn",
            description: "記事管理",
            private: false,
            defaultBranch: "main",
          },
        ],
        nextPage: null,
      },
    }),
  );
  let opened = false;
  await page.route("**/api/repository", async (route) => {
    expect(route.request().postDataJSON().repo).toBe("author/zenn");
    opened = true;
    await route.fulfill({ body: "opened" });
  });
  await page.goto("/");
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await expect(
    page.getByText("GitHubへの反映には別途コミット・pushが必要です。", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: /author\/zenn/ }).click();
  await expect(page.getByLabel("リポジトリ名（一覧から選択、または直接入力）")).toHaveValue(
    "author/zenn",
  );
  await page.getByRole("button", { name: "開く", exact: true }).click();
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  expect(opened).toBe(true);
});

test("未保存の原稿があっても切り替え後は新しいリポジトリだけを編集する", async ({ page }) => {
  let selected = false;
  let unloads = 0;
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        online: true,
        login: "author",
        repo: selected ? "author/new" : "author/old",
        branch: "main",
      },
    }),
  );
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: { files: [selected ? "articles/new.md" : "articles/old.md"], zenn: "", online: true },
    }),
  );
  await page.route("**/api/source?*", (route) =>
    route.fulfill({ body: selected ? "新しいリポジトリの本文" : "元のリポジトリの本文" }),
  );
  await page.route("**/api/repositories?*", (route) =>
    route.fulfill({
      json: {
        repositories: [
          { fullName: "author/new", description: null, private: false, defaultBranch: "main" },
        ],
        nextPage: null,
      },
    }),
  );
  await page.route("**/api/repository", async (route) => {
    selected = true;
    await route.fulfill({ body: "opened" });
  });
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") {
      unloads++;
      await dialog.dismiss();
    } else await dialog.accept();
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.locator('[data-dashboard-id="articles/old.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/old.md");
  await page.locator("#source-mode").click();
  await page.locator("#source").fill("未保存の変更");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "author/new", exact: true }).click();
  await page.getByRole("button", { name: "開く", exact: true }).click();
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.locator('[data-dashboard-id="articles/new.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/new.md");
  await page.locator("#source-mode").click();
  await expect(page.locator("#source")).toHaveValue("新しいリポジトリの本文");
  expect(unloads).toBe(0);
});

test("執筆中の記事に作成元のブランチを表示し、別ブランチでは保存できない", async ({ page }) => {
  const files: Record<string, string> = {
    "articles/elsewhere.md":
      '---\ntitle: 別ブランチの下書き\npublished: false\nstudio_branch: "article/elsewhere"\n---\n\n本文\n',
    "articles/here.md":
      '---\ntitle: このブランチの下書き\npublished: false\nstudio_branch: "main"\n---\n\n本文\n',
  };
  const saves: string[] = [];
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { online: true, login: "author", repo: "author/manuscripts", branch: "main" },
    }),
  );
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: Object.keys(files),
        branch: "main",
        manuscriptMetadata: {
          "articles/elsewhere.md": { published: false, topics: [], branch: "article/elsewhere" },
          "articles/here.md": { published: false, topics: [], branch: "main" },
        },
        publicationStatus: { "articles/elsewhere.md": false, "articles/here.md": false },
        online: true,
        zenn: "",
      },
    }),
  );
  await page.route("**/api/source?*", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id")!;
    if (route.request().method() === "PUT") {
      saves.push(id);
      return route.fulfill({ body: "GitHubに保存しました" });
    }
    return route.fulfill({ body: files[id] });
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /記事/ }).click();
  const elsewhere = page.locator('[data-dashboard-id="articles/elsewhere.md"]');
  await expect(elsewhere.getByTestId("article-branch")).toHaveText(
    "article/elsewhere（別ブランチ・保存不可）",
  );
  await expect(
    page.locator('[data-dashboard-id="articles/here.md"]').getByTestId("article-branch"),
  ).toHaveText("main");

  await elsewhere.click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/elsewhere.md");
  await expect(page.getByTestId("active-branch")).toHaveText(
    "article/elsewhere（別ブランチ・保存不可）",
  );
  await expect(page.locator("#save")).toBeDisabled();
  await expect(page.getByTestId("read-only-branch")).toContainText("読み取り専用です。");
  await expect(page.locator("#insert-image")).toBeDisabled();
  await expect(page.locator("#writing-assist")).toBeDisabled();
  await expect(page.locator('.vditor-wysiwyg [contenteditable="false"]').first()).toBeVisible();
  await page.locator("#source-mode").click();
  await expect(page.locator("#source")).toHaveAttribute("readonly", "");
  await expect(page.locator("#web")).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.locator("#status")).toContainText("article/elsewhere を開いてから保存");
  expect(saves).toEqual([]);

  // A draft of the open branch stays editable.
  await page.locator('[data-id="articles/here.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/here.md");
  await expect(page.getByTestId("active-branch")).toHaveText("main");
  await expect(page.getByTestId("read-only-branch")).toHaveCount(0);
  await expect(page.locator("#source")).not.toHaveAttribute("readonly");
  await expect(page.locator("#save")).toBeEnabled();
});
