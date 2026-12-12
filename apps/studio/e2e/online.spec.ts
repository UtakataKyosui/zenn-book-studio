import { test, expect } from "./fixtures.ts";
import { readFile } from "node:fs/promises";
import { browserBook } from "@utakatakyosui/zenn-book-core/browser";

test("セッション初回取得の失敗は再試行で復旧できる", async ({ page }) => {
  let failed = true;
  await page.route("**/api/session", (route) =>
    failed
      ? route.fulfill({ status: 503, body: "一時停止中" })
      : route.fulfill({ json: { online: true, login: null, repo: null, branch: null } }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("一時停止中");
  await expect(page.locator("#save")).toHaveCount(0);
  failed = false;
  await page.getByRole("button", { name: "再試行" }).click();
  await expect(page.getByRole("link", { name: "GitHubでログイン" })).toBeVisible();
});

test("再接続時のセッション取得失敗や別ブランチの応答でも未保存の原稿を維持する", async ({
  page,
}) => {
  let branch = "main";
  await page.route("**/api/session", (route) =>
    branch
      ? route.fulfill({ json: { online: true, login: "author", repo: "author/book", branch } })
      : route.fulfill({ status: 503, body: "一時停止中" }),
  );
  const id = "books/demo/config.yaml";
  await page.route("**/api/library", (route) =>
    route.fulfill({ json: { files: [id], zenn: "", online: true } }),
  );
  let saved = "title: 元の本\n";
  await page.route("**/api/source?*", (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON().source;
    return route.fulfill({ body: saved });
  });
  await page.goto("/");
  await page.locator(`[data-dashboard-id="${id}"]`).click();
  const source = page.locator("#source");
  const draft = "title: 未保存の本\n";
  await source.fill(draft);
  branch = "";
  // The e2e project has no DOM types, so the browser-side code is a string.
  await page.evaluate('dispatchEvent(new Event("offline")); dispatchEvent(new Event("online"));');
  const alert = page.getByRole("alert").filter({ hasText: "セッションを確認できません" });
  await expect(alert).toContainText("一時停止中");
  await expect(source).toHaveValue(draft);
  const retry = alert.getByRole("button", { name: "再試行" });
  branch = "other";
  await retry.click();
  await expect(alert).toContainText("保存先が変わりました");
  await expect(source).toHaveValue(draft);
  branch = "main";
  await retry.click();
  await expect(alert).toHaveCount(0);
  await expect(source).toHaveValue(draft);
  await page.locator("#save").click();
  await expect(page.getByTestId("save-state")).toContainText("保存済み");
  expect(saved).toBe(draft);
});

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
  // The online version leads with the remote MCP endpoint and keeps the stdio server as a fallback.
  const guide = dialog.locator("#mcp-guide");
  await expect(guide.getByText("リモート MCP", { exact: true })).toBeVisible();
  await guide.getByRole("button", { name: /MCP 連携/ }).click();
  await expect(guide.locator("pre").first()).toHaveText(
    `claude mcp add --transport http zenn-book-studio ${new URL(page.url()).origin}/mcp`,
  );
  await expect(guide.getByText("手元の原稿をローカルで使う場合")).toHaveCount(0);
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

test("Workers AIのモデルはアカウントIDとトークンを入力して使い、保存しない", async ({ page }) => {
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
  await page.route("**/api/writing-keys", (route) =>
    route.fulfill({ json: { anthropic: false, openai: false } }),
  );
  await page.route("**/api/style-guide", (route) =>
    route.fulfill({ json: { available: false, length: 0, truncated: false } }),
  );
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/writing-assist", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ body: "続きの提案", contentType: "text/plain; charset=utf-8" });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  await dialog.getByLabel("モデル").selectOption("workers-ai/@cf/openai/gpt-oss-120b");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  await expect(dialog.getByText("AI Gateway のリクエストログにも記録しません")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "このブラウザに保存" })).toHaveCount(0);
  const generate = dialog.getByRole("button", { name: "提案を生成" });
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Cloudflare のアカウント ID").fill("0123456789abcdef0123456789abcdef");
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Cloudflare の API トークン").fill("cf-token");
  await generate.click();
  await expect(dialog.getByText("続きの提案")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    model: "workers-ai/@cf/openai/gpt-oss-120b",
    accountId: "0123456789abcdef0123456789abcdef",
    apiKey: "cf-token",
  });
});

test("ブラウザのWasmで日本語・画像・複数章のPDFを生成し、Zenn記法をプレビューする", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const files: Record<string, string> = {
    "books/demo/config.yaml": "title: ブラウザで作る本\nchapters: [intro, next]\ntoc_depth: 1\n",
    "books/demo/print.yaml": "size: A5\nauthor: テスト著者\ncolophon: テスト発行元\n",
    "books/demo/intro.md":
      "---\ntitle: はじめに\n---\n\n# 執筆テスト\n\n日本語の本文です。 $x^2$\n\n![画像](/images/sample.png)\n\n$$\n\\frac{1}{2}\n$$\n\n:::message alert\nZennの注意書き\n:::\n\n## 補足\n",
    "books/demo/next.md":
      "---\ntitle: 続きの章\n---\n\n# 次の見出し\n\n二つ目の章です。\n\nhttps://laravel.com/blog/introducing-laravel-for-go\n",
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
          tocDepth: 1,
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
  const embedOrigin = "https://embed.zenn.studio";
  await page.route(embedOrigin + "/card", (route) =>
    route.fulfill({
      body: `<p></p><script>
        const id = location.hash.slice(1);
        addEventListener("message", (event) => {
          const { type, data } = JSON.parse(event.data);
          if (type !== "rendering") return;
          document.querySelector("p").textContent = decodeURIComponent(data.src);
          parent.postMessage(JSON.stringify({ type: "resize", data: { id, height: 120 } }), "*");
        });
        parent.postMessage(JSON.stringify({ type: "ready", data: { id } }), "*");
      </script>`,
      contentType: "text/html",
    }),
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
  const frame = page.frameLocator("#preview");
  await expect(frame.locator("embed-katex:not([display-mode]) .katex")).toBeVisible();
  await expect(frame.locator("embed-katex[display-mode] .katex-display .mfrac")).toBeVisible();
  const alert = frame.locator("aside.msg.alert");
  await expect(alert).toContainText("Zennの注意書き");
  await expect(alert).toHaveCSS("display", "flex");
  await expect(frame.getByRole("heading", { name: "執筆テスト" })).toHaveCSS(
    "border-bottom-style",
    "solid",
  );
  await expect(frame.locator("img")).toBeVisible();
  const headings = frame.getByRole("navigation", { name: "チャプターの目次" });
  await expect(headings.getByRole("link")).toHaveText(["執筆テスト"]);
  await headings.getByRole("link", { name: "執筆テスト" }).click();
  await expect(page.frameLocator("#preview").locator("h1:target")).toHaveText("執筆テスト");
  const toc = page.getByRole("navigation", { name: "本の目次", exact: true });
  await expect(toc).toContainText("ブラウザで作る本");
  await expect(toc.getByRole("button", { name: "前の章", exact: true })).toBeDisabled();
  await toc.getByRole("button", { name: "次の章", exact: true }).click();
  await expect(page.frameLocator("#preview").locator("body")).toContainText("二つ目の章です。");
  const card = frame.locator('iframe[src^="https://embed.zenn.studio/card#"]');
  await expect(card).toHaveAttribute(
    "data-content",
    encodeURIComponent("https://laravel.com/blog/introducing-laravel-for-go"),
  );
  await expect(
    card.contentFrame().getByText("https://laravel.com/blog/introducing-laravel-for-go"),
  ).toBeVisible();
  await expect(card).toHaveAttribute("height", "120");
  await expect(headings.getByRole("link")).toHaveText(["次の見出し"]);
  await expect(toc.getByLabel("目次", { exact: true })).toHaveValue("1");
  await expect(toc.getByRole("button", { name: "次の章", exact: true })).toBeDisabled();
  await toc.getByLabel("目次", { exact: true }).selectOption("0");
  await expect(page.frameLocator("#preview").locator("body")).toContainText("Zennの注意書き");
  await expect(toc.getByLabel("章内目次", { exact: true })).toHaveValue("1");
  await toc.getByLabel("章内目次", { exact: true }).selectOption("0");
  await expect(headings).toHaveCount(0);
  await toc.getByLabel("章内目次", { exact: true }).selectOption("2");
  await expect(headings.getByRole("link")).toHaveText(["執筆テスト", "補足"]);
  await page.getByRole("button", { name: "閉じて執筆に戻る" }).click();
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByLabel("PCでのプレビュー").selectOption("side");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await page.locator("#print").click();
  await expect(page.locator("#status")).toHaveText("技術書典向け 本文PDF", { timeout: 60_000 });
  const pdfSide = page.getByRole("region", { name: "技術書典向け 本文PDF" });
  await expect(pdfSide.locator("#side-preview")).toHaveAttribute("src", /^blob:/);
  const downloadPromise = page.waitForEvent("download");
  await pdfSide.locator("#download").click();
  const download = await downloadPromise;
  const path = testInfo.outputPath("online.pdf");
  await download.saveAs(path);
  const pdf = await readFile(path);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(10_000);
  expect(errors).toEqual([]);
  expect([...new Set(external)]).toEqual([embedOrigin + "/card"]);
});

test("PCの右横で記事と本をプレビューし、スマホではモーダルを使う", async ({ page }) => {
  const article = "articles/sample.md";
  const config = "books/demo/config.yaml";
  const chapter = "books/demo/intro.md";
  const next = "books/demo/next.md";
  const files: Record<string, string> = {
    [article]: "---\ntitle: 記事\n---\n\n# 最初の記事\n",
    [config]: "title: 本\nchapters: [intro, next]\ntoc_depth: 1\n",
    [chapter]: "---\ntitle: はじめに\n---\n\n# 本の章\n",
    [next]: "---\ntitle: 続き\n---\n\n# 次の章の本文\n",
  };
  await page.setViewportSize({ width: 1440, height: 900 });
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
  await page.route("**/api/preview?*", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id")!;
    if (id === article) return route.fulfill({ json: { id, source: files[id] } });
    const selected = id === config ? chapter : id;
    return route.fulfill({
      json: {
        id: selected,
        source: files[selected],
        book: {
          title: "本",
          summary: "",
          tocDepth: 1,
          chapters: [
            { id: chapter, title: "はじめに", source: files[chapter] },
            { id: next, title: "続き", source: files[next] },
          ],
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.locator(`[data-dashboard-id="${article}"]`).click();

  const layout = page.getByLabel("PCでのプレビュー");
  const modal = page.getByRole("dialog", { name: "Zennプレビュー", exact: true });
  await page.locator("#web").click();
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: "閉じて執筆に戻る" }).click();
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await layout.selectOption("side");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByRole("link", { name: "編集に戻る" }).click();

  const side = page.getByRole("region", { name: "Zennプレビュー" });
  const rendered = page.frameLocator("#side-preview");
  await expect(rendered.getByRole("heading", { name: "最初の記事" })).toBeVisible();
  const editorBox = await page.locator(".editor-column").boundingBox();
  const previewBox = await side.boundingBox();
  expect(previewBox!.x).toBeGreaterThanOrEqual(editorBox!.x + editorBox!.width);
  expect(previewBox!.y).toBe(editorBox!.y);

  const visual = page.locator('.vditor-wysiwyg [contenteditable="true"]');
  await visual.getByRole("heading", { name: "最初の記事" }).click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("の追記");
  await expect(rendered.getByRole("heading", { name: "最初の記事の追記" })).toBeVisible();

  await page.locator("#source-mode").click();
  await page.locator("#source").fill(files[article] + "\n未保存の本文\n");
  await expect(rendered.getByText("未保存の本文")).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("未保存の変更");
  await expect(modal).toHaveCount(0);
  await page.getByRole("button", { name: "原稿一覧に戻る" }).click();
  await page.getByRole("button", { name: "破棄する", exact: true }).click();

  await page.reload();
  await page.locator(`[data-dashboard-id="${config}"]`).click();
  await expect(rendered.getByRole("heading", { name: "本の章" })).toBeVisible();
  const toc = side.getByRole("navigation", { name: "本の目次" });
  await toc.getByRole("button", { name: "次の章", exact: true }).click();
  await expect(rendered.getByRole("heading", { name: "次の章の本文" })).toBeVisible();
  await expect(page.getByTestId("active-file")).toHaveText(config);
  await page.locator(`[data-id="${chapter}"]`).click();
  await expect(rendered.getByRole("heading", { name: "本の章" })).toBeVisible();
  await expect(toc.getByLabel("章内目次")).toHaveValue("1");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(side).toHaveCount(0);
  await page.locator("#web").click();
  await expect(
    modal.frameLocator("#preview").getByRole("heading", { name: "本の章" }),
  ).toBeVisible();
  await modal.getByRole("button", { name: "閉じて執筆に戻る" }).click();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(side).toBeVisible();
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await expect(layout).toHaveValue("side");
  await layout.selectOption("modal");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await expect(side).toHaveCount(0);
  await expect(page.locator("#web")).toBeVisible();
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
  // Articles use the full width; other articles are reached from the dashboard.
  await expect(page.locator(".manuscript-sidebar")).toHaveCount(0);
  await page.getByRole("link", { name: "設定", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await page.getByRole("link", { name: "編集に戻る" }).press("Enter");
  await expect(page.getByTestId("active-file")).toHaveText("articles/demo.md");
  await page.locator("#source-mode").click();
  await page.locator("#source").fill(source + "オンラインで追記\n");
  await expect(page.getByTestId("save-state")).toHaveText("未保存の変更");
  const back = page.getByRole("button", { name: "原稿一覧に戻る" });
  await back.press("Enter");
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.getByRole("button", { name: "キャンセル" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(back).toBeFocused();
  // Without Lint and without the AI review turned on, saving needs no dialog.
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("GitHubに保存しました");
  await expect(page.getByTestId("save-state")).toContainText("に保存済み");
  expect(saved).toContain("オンラインで追記");
});

test("ローカル版の設定ページからリポジトリを選び直せる", async ({ page }) => {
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
  const settings = page.getByRole("link", { name: "設定", exact: true });
  await settings.press("Enter");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await page.getByRole("link", { name: "編集に戻る" }).press("Enter");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  await settings.click();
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
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "author/new", exact: true }).click();
  await page.getByRole("button", { name: "開く", exact: true }).click();
  await page.getByRole("tab", { name: /^記事/ }).click();
  await page.locator('[data-dashboard-id="articles/new.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("articles/new.md");
  await page.locator("#source-mode").click();
  await expect(page.locator("#source")).toHaveValue("新しいリポジトリの本文");
  expect(unloads).toBe(0);
});

test("Cloudflare にログインすると、アカウント ID とトークンを入力せずに Workers AI を使える", async ({
  page,
}) => {
  let connected = false;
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
  await page.route("**/api/writing-keys", (route) =>
    route.fulfill({
      json: {
        anthropic: false,
        openai: false,
        cloudflareLogin: true,
        workersAi: connected,
        ...(connected && { cloudflareAccountId: "0123456789abcdef0123456789abcdef" }),
      },
    }),
  );
  await page.route("**/api/style-guide", (route) =>
    route.fulfill({ json: { available: false, length: 0, truncated: false } }),
  );
  await page.route(/\/auth\/cloudflare\/login/, (route) => {
    connected = true;
    return route.fulfill({
      body: "<title>Cloudflare にログインしました</title>",
      contentType: "text/html; charset=utf-8",
    });
  });
  await page.route("**/auth/cloudflare/logout", (route) => {
    connected = false;
    return route.fulfill({ status: 204 });
  });
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/writing-assist", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ body: "続きの提案", contentType: "text/plain; charset=utf-8" });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  await dialog.getByLabel("モデル").selectOption("workers-ai/@cf/openai/gpt-oss-120b");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  const generate = dialog.getByRole("button", { name: "提案を生成" });
  await expect(generate).toBeDisabled();
  const login = dialog.getByRole("link", { name: "Cloudflare にログイン" });
  await expect(login).toHaveAttribute(
    "href",
    "/auth/cloudflare/login?returnTo=%2Fbooks%2Fdemo%2Fintro",
  );
  await expect(login).not.toHaveAttribute("target", "_blank");
  await login.click();
  await expect(page).toHaveTitle("Cloudflare にログインしました");
  // Signing in sends the writer back to where they were.
  await page.goto("/books/demo/intro");
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  await dialog.getByLabel("モデル").selectOption("workers-ai/@cf/openai/gpt-oss-120b");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  await expect(dialog.getByText("Cloudflare にログイン済みです")).toBeVisible();
  await expect(generate).toBeEnabled();
  await generate.click();
  await expect(dialog.getByText("続きの提案")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ model: "workers-ai/@cf/openai/gpt-oss-120b" });
  expect(requests[0]).not.toHaveProperty("accountId");
  expect(requests[0]).not.toHaveProperty("apiKey");
  await dialog.getByRole("button", { name: "Cloudflare からログアウト" }).click();
  await expect(dialog.getByRole("link", { name: "Cloudflare にログイン" })).toBeVisible();
  await expect(generate).toBeDisabled();
});

test("スマホ幅でも設定ページの全項目を横にはみ出さず操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { online: true, login: "author", repo: "author/old", branch: "main" } }),
  );
  await page.route("**/api/library", (route) =>
    route.fulfill({ json: { files: ["articles/old.md"], zenn: "", online: true } }),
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
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  for (const name of ["表示設定", "執筆時設定", "リポジトリ設定", "アカウント"])
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await page.getByLabel("PCでのプレビュー").selectOption("side");
  await page.getByRole("button", { name: "author/new", exact: true }).click();
  await expect(page.getByRole("button", { name: "開く", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
  expect(await page.locator("html").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
});

test("前回の一覧をすぐ表示し、その後に追加された原稿のURLもダッシュボードに戻さず開く", async ({
  context,
}) => {
  const session = { online: true, login: "author", repo: "author/manuscripts", branch: "main" };
  const cached = { files: ["articles/old.md"], zenn: "", online: true, pdf: true };
  // The browser kept the index from before articles/new.md was added.
  await context.addInitScript(
    ([session, cached]) => {
      localStorage.setItem("studio:cache:v1:session", JSON.stringify(session));
      localStorage.setItem(
        "studio:cache:v1:library:online:author/manuscripts:main",
        JSON.stringify(cached),
      );
    },
    [session, cached] as const,
  );
  await context.route("**/api/session", (route) => route.fulfill({ json: session }));
  // The server's index arrives only once the test lets it, to every request waiting for it.
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await context.route("**/api/library", async (route) => {
    await answered;
    await route.fulfill({ json: { ...cached, files: ["articles/new.md", "articles/old.md"] } });
  });
  await context.route("**/api/source?*", (route) =>
    route.fulfill({ body: "---\ntitle: 新しい記事\n---\n\n本文\n" }),
  );

  // The cached index is drawn before the server answers.
  const dashboard = await context.newPage();
  await dashboard.goto("/");
  await dashboard.getByRole("tab", { name: /^記事/ }).click();
  await expect(dashboard.locator('[data-dashboard-id="articles/old.md"]')).toBeVisible();
  await dashboard.close();

  // The editor is ready long before the index: the URL waits for it instead of being refused.
  const page = await context.newPage();
  await page.goto("/articles/new.md");
  await page.getByRole("tab", { name: /^記事/ }).click();
  // The cards are enabled once the editor is ready.
  await expect(page.locator('[data-dashboard-id="articles/old.md"]')).toBeEnabled();
  await page.waitForTimeout(500);
  // Not sent back to the dashboard at "/".
  await expect(page).toHaveURL(/\/articles\/new(\.md)?$/);
  answer();
  await expect(page.getByTestId("active-file")).toHaveText("articles/new.md");
  await expect(page).toHaveURL(/\/articles\/new(\.md)?$/);
});
