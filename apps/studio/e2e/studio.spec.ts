import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";

async function fill(page: Page, values: Record<string, string>, submit: string) {
  const dialog = page.getByRole("dialog");
  for (const [name, value] of Object.entries(values))
    await dialog.locator("#field-" + name).fill(value);
  await dialog.getByRole("button", { name: submit }).click();
  await expect(dialog).toBeHidden();
}

test("Dashboardから本を検索して編集し、未保存の変更を確認して戻る", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  await expect(page.getByTestId("active-file")).toHaveCount(0);
  await page.getByRole("textbox", { name: "記事・本を検索" }).fill("見つからない原稿");
  await expect(page.getByText("一致する記事・本がありません。")).toBeVisible();
  await page.getByRole("textbox", { name: "記事・本を検索" }).fill("共通の本");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator("#source").fill("未保存の編集");
  const back = page.getByRole("button", { name: "原稿一覧に戻る" });
  await back.press("Enter");
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.getByRole("button", { name: "キャンセル" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(back).toBeFocused();
  await expect(page.locator("#source")).toHaveValue("未保存の編集");
  await back.click();
  await confirmation.getByRole("button", { name: "キャンセル" }).click();
  await expect(page.locator("#source")).toHaveValue("未保存の編集");
  await back.click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "破棄する", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
});

test("ヘルプから使い方を読み、Issue とリポジトリへのリンクを開ける", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "ヘルプ" }).click();
  const dialog = page.getByRole("dialog", { name: "ヘルプ" });
  await expect(dialog.getByRole("heading", { name: "AI の提案を本文に反映する" })).toBeVisible();
  const repository = "https://github.com/UtakataKyosui/zenn-book-studio";
  await expect(dialog.getByRole("link", { name: /Issue を立てる/ })).toHaveAttribute(
    "href",
    repository + "/issues/new",
  );
  await expect(dialog.getByRole("link", { name: repository })).toHaveAttribute("href", repository);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("WYSIWYG保存・Zenn記法保持・PDF出力", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await expect(page.locator(".manuscript-sidebar")).toBeVisible();
  // The open book's chapters are listed directly, without expanding a group.
  await expect(page.locator('[data-id="books/demo/intro.md"]')).toBeVisible();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await expect(page.locator("#visual-pane")).toBeVisible();
  const document = page.locator('.vditor-wysiwyg [contenteditable="true"]');
  await expect(document).toContainText("本文です。");
  await expect(page.locator("#preview")).toHaveCount(0);
  // Zenn blocks read as labelled chips in WYSIWYG instead of their marker ids.
  const preserved = page.locator(".vditor-wysiwyg [data-zenn-preserved]");
  await expect(preserved).toHaveAttribute(
    "data-zenn-preserved",
    /警告メッセージ「Zennの注意書き」/,
  );
  await page.locator("#web").click();
  const previewDialog = page.getByRole("dialog", { name: "Zennプレビュー" });
  await expect(previewDialog).toBeVisible();
  await expect(previewDialog.locator("#preview")).toBeVisible();
  await previewDialog.getByRole("button", { name: "閉じて執筆に戻る" }).click();
  await expect(previewDialog).toHaveCount(0);
  await expect(document).toContainText("本文です。");
  const sourceUrl = "/api/source?id=books/demo/intro.md";
  const original = await (await request.get(sourceUrl)).text();
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(await (await request.get(sourceUrl)).text()).toBe(original);

  await document.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type("追記しました。");
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  const saved = await (await request.get(sourceUrl)).text();
  expect(saved).toContain("追記しました。");
  expect(saved).toContain(":::message alert\nZennの注意書き\n:::");
  expect(saved).toMatch(/^---\ntitle: はじめに\n---\n/);

  await page.locator("#source-mode").click();
  await expect(page.locator("#source")).toHaveValue(saved);
  await page.locator("#visual-mode").click();
  await expect(document).toContainText("追記しました。");

  await page.locator("#insert-image").click();
  await fill(page, { path: "/images/sample.png", alt: "サンプル画像" }, "挿入");
  await expect(document.locator("img")).toBeVisible();
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(await (await request.get(sourceUrl)).text()).toContain("/images/sample.png");

  await page.getByRole("link", { name: "設定", exact: true }).click();
  await page.getByLabel("PCでのプレビュー").selectOption("side");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByRole("link", { name: "編集に戻る" }).click();
  const zennSide = page.getByRole("region", { name: "Zennプレビュー" });
  const rendered = zennSide.frameLocator("#side-preview");
  await expect(rendered.getByText("追記しました。")).toBeVisible();

  await page
    .locator("#print-options")
    .getByRole("button", { name: /紙の本の設定/ })
    .click();
  await page
    .locator("#print-settings")
    .fill("size: A5\nauthor: テスト著者\nedition: 初版\ncolophon: テスト発行元\n");
  await page.locator("#print").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "保存して表示" }).click();
  const pdfSide = page.getByRole("region", { name: "技術書典向け 本文PDF" });
  await expect(pdfSide.locator("#download")).toBeVisible({ timeout: 30000 });
  await expect(pdfSide.locator("#side-preview")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("dialog", { name: "技術書典向け 本文PDF" })).toHaveCount(0);
  await page.locator("#web").click();
  await expect(rendered.getByText("追記しました。")).toBeVisible();
  expect(await (await request.get("/api/source?id=books/demo/print.yaml")).text()).toContain(
    "size: A5",
  );
  const pdf = await request.get("/api/book.pdf?book=demo");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await page.locator('[data-id="books/demo/config.yaml"]').click();
  await expect(zennSide.locator("#side-preview")).toHaveAttribute("src", /\/books\/demo$/);
  await expect(rendered.getByRole("heading", { name: "共通の本", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("入力してすぐに保存しても、保存しましたの表示が残る", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("zenn-studio:save-check", "0"));
  const writes: string[] = [];
  await page.route("**/api/source?**", (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    writes.push(route.request().postDataJSON().source);
    return route.fulfill({ body: "保存しました" });
  });
  await page.goto("/books/demo/intro");
  const document = page.locator('.vditor-wysiwyg [contenteditable="true"]');
  await document.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.type("すぐに保存。");
  await page.keyboard.press("Control+s");
  const status = page.locator("#status");
  await expect(status).toHaveText("保存しました");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toContain("すぐに保存。");
  // Vditor reports the typed text 800 ms after the last key, which is after this save.
  await page.waitForTimeout(1200);
  await expect(status).toHaveText("保存しました");
  // A new edit still replaces the message.
  await page.keyboard.type("続き");
  await expect(status).toHaveText("");
});

test("エディターのアイコンを、画面を止める同期通信で取りにいかない", async ({ page }) => {
  const icons = page.waitForRequest("**/vendor/vditor/dist/js/icons/ant.js");
  await page.goto("/books/demo/intro");
  // Vditor's own loader makes a synchronous XHR. A reload during it never finishes under page.route.
  expect((await icons).resourceType()).toBe("script");
  await expect(page.locator('.vditor-wysiwyg [contenteditable="true"]')).toBeVisible();
  await expect(page.locator("#vditorIconScript")).toHaveCount(1);
});

test("PDFデザインを設定して、保存せずに冒頭だけプレビューし、保存するとdesignだけを書き換える", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const printUrl = "/api/source?id=books/demo/print.yaml";
  const existing = await request.get(printUrl);
  const before = existing.ok() ? await existing.text() : null;
  const commented = "# 判型は変えない\nsize: A5 # 本文\ndesign:\n  indent: 1.5em\n";
  expect(
    (
      await request.put(printUrl, {
        headers: { Origin: "http://127.0.0.1:44310" },
        data: { source: commented, original: before },
      })
    ).ok(),
  ).toBe(true);
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await page
    .locator("#print-options")
    .getByRole("button", { name: /紙の本の設定/ })
    .click();
  const design = page.locator("#print-design");
  await expect(page.getByRole("group", { name: "PDFデザイン" })).toBeVisible();
  await expect(design.locator("#design-theme option")).toHaveText([
    "指定しない",
    "default（標準）",
    "compact（ページ数を抑える）",
    "readable（ゆったり読みやすく）",
    "technical（技術書向け）",
    "elegant（文芸書風の落ち着いた紙面）",
    "modern（色を生かした軽快な紙面）",
  ]);

  await design.locator("#design-fontSize").fill("9px");
  await expect(design.getByText("長さ（mm / pt / em）")).toBeVisible();
  await expect(design.locator("#design-preview")).toBeDisabled();
  await design.locator("#design-fontSize").fill("10pt");
  await expect(design.locator("#design-preview")).toBeEnabled();
  await design.locator("#design-theme").selectOption("compact");
  await design.locator("#design-marginX").fill("15mm");
  await design.locator("#design-accentColor-text").fill("#336699");
  await expect(design.locator("#design-chapterStyle option").first()).toHaveText(
    "指定しない（「第N章」と罫線）",
  );
  await design.locator("#design-chapterStyle").selectOption("band");
  await design.locator("#design-runningHead").selectOption("false");
  await expect(page.locator("#print-settings")).toHaveValue(/^# 判型は変えない\n/);
  await expect(page.locator("#print-settings")).toHaveValue(/theme: compact/);
  await expect(page.locator("#print-settings")).toHaveValue(/indent: 1\.5em/);

  await design.locator("#design-preview").click();
  await expect(design.locator("#design-preview-frame")).toHaveAttribute("src", /^blob:/, {
    timeout: 30_000,
  });
  // The preview does not save: the file on disk is unchanged.
  expect(await (await request.get(printUrl)).text()).toBe(commented);

  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  const saved = await (await request.get(printUrl)).text();
  expect(saved).toMatch(/^# 判型は変えない\n/);
  expect(saved).toContain("theme: compact");
  expect(saved).toContain("fontSize: 10pt");
  expect(saved).toContain("x: 15mm");
  expect(saved).toContain('accentColor: "#336699"');
  expect(saved).toContain("indent: 1.5em");
  expect(saved).toContain("chapterStyle: band");
  expect(saved).toContain("runningHead: false");
  expect(saved).toContain("size: A5 # 本文\n");
});

test("現在のPDFデザインをプリセットとして保存し、選んで組版し、削除できる", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const printUrl = "/api/source?id=books/demo/print.yaml";
  const presetsUrl = "/api/source?id=.zenn-studio/print-presets.yaml";
  const existing = await request.get(printUrl);
  const before = existing.ok() ? await existing.text() : null;
  expect(
    (
      await request.put(printUrl, {
        headers: { Origin: "http://127.0.0.1:44310" },
        data: { source: "size: B5\n", original: before },
      })
    ).ok(),
  ).toBe(true);
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page
    .locator("#print-options")
    .getByRole("button", { name: /紙の本の設定/ })
    .click();
  const design = page.locator("#print-design");
  await design.locator("#design-theme").selectOption("technical");
  await design.locator("#design-accentColor-text").fill("#8a2be2");
  await design.locator("#design-codeLineNumbers").selectOption("false");
  await expect(design.locator("#design-preset-save")).toBeDisabled();
  await design.locator("#design-preset-name").fill("technical");
  await expect(design.getByText("組み込みのプリセットと同じ名前は使えません")).toBeVisible();
  await design.locator("#design-preset-name").fill("my-tech");
  await design.locator("#design-preset-label").fill("自分用の技術書");
  await design.locator("#design-preset-save").click();
  await expect(design.getByRole("status")).toContainText("プリセット「my-tech」");

  const presets = await (await request.get(presetsUrl)).text();
  expect(presets).toContain("my-tech:");
  expect(presets).toContain("label: 自分用の技術書");
  expect(presets).toContain("theme: technical");
  expect(presets).toContain('accentColor: "#8a2be2"');
  expect(presets).toContain("lineNumbers: false");
  // The book now uses the new preset, and the values moved into it.
  await expect(design.locator("#design-theme")).toHaveValue("my-tech");
  await expect(design.locator("#design-theme option[value=my-tech]")).toHaveText(
    "自分用の技術書（my-tech）",
  );
  await expect(design.locator("#design-accentColor-text")).toHaveValue("");
  await expect(design.locator("#design-accentColor-text")).toHaveAttribute(
    "placeholder",
    "#8a2be2",
  );
  await expect(page.locator("#print-settings")).toHaveValue(/theme: my-tech/);

  await design.locator("#design-preview").click();
  await expect(design.locator("#design-preview-frame")).toHaveAttribute("src", /^blob:/, {
    timeout: 30_000,
  });
  await page.locator("#save").click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  const saved = await (await request.get(printUrl)).text();
  expect(saved).toContain("theme: my-tech");
  expect(saved).not.toContain("accentColor");

  page.once("dialog", (dialog) => void dialog.accept());
  await design.locator("#design-preset-delete").click();
  await expect(design.getByRole("status")).toContainText("削除しました");
  expect(await (await request.get(presetsUrl)).text()).not.toContain("my-tech");
  await expect(design.locator("#design-theme")).toHaveValue("");
});

test("執筆補助は未保存の本文を使い、確認した提案だけをエディターに反映する", async ({
  page,
  request,
}) => {
  const sourceUrl = "/api/source?id=books/demo/intro.md";
  const original = await (await request.get(sourceUrl)).text();
  const metadata = "---\ntitle: 非公開の設定\n---\n";
  await page.route("/api/writing-assist", async (route) => {
    const input = route.request().postDataJSON();
    if (input.task === "review") {
      expect(input.body).toBe("レビュー済みの本文\n\n続きの本文\n");
      expect(route.request().headers().accept).toBe("application/json");
      await route.fulfill({
        json: {
          findings: [
            {
              quote: "続きの本文",
              reason: "表現が曖昧です",
              suggestion: "続きの文章",
              severity: "high",
              needsVerification: false,
            },
            {
              quote: "本文",
              reason: "原稿に2か所あります",
              suggestion: "文章",
              severity: "medium",
              needsVerification: false,
            },
          ],
        },
      });
      return;
    }
    const rewrite = input.task === "rewrite";
    expect(input).toEqual({
      model: rewrite ? "anthropic/claude-opus-5-5" : "openai/gpt-6.2-sol",
      apiKey: rewrite ? "test-claude-key" : "test-openai-key",
      task: rewrite ? "rewrite" : "continue",
      body: rewrite ? "未保存の本文\n" : "レビュー済みの本文\n",
      instruction: "",
      ...(input.compareRewrite
        ? { compareRewrite: true, effort: "high", researchLinks: true }
        : {}),
    });
    if (rewrite) {
      expect(route.request().headers().accept).toBe("application/x-ndjson");
      await route.fulfill({
        contentType: "application/x-ndjson",
        body: (input.compareRewrite
          ? [
              { type: "progress", stage: "research" },
              { type: "progress", stage: "draft" },
              { type: "progress", stage: "repair" },
              { type: "progress", stage: "review" },
              { type: "progress", stage: "validate" },
              { type: "progress", stage: "repair" },
              {
                type: "result",
                result: {
                  draft: { text: "推敲した本文", elapsedMs: 1200, tokens: 100, repairs: 1 },
                  reviewed: { text: "レビュー済みの本文", elapsedMs: 800, tokens: 150, repairs: 1 },
                },
              },
            ]
          : [
              { type: "progress", stage: "draft" },
              { type: "progress", stage: "validate" },
              { type: "progress", stage: "repair" },
              { type: "result", result: "推敲した本文" },
            ]
        )
          .map((event) => JSON.stringify(event) + "\n")
          .join(""),
      });
      return;
    }
    await route.fulfill({ contentType: "text/plain", body: "続きの本文" });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  const chapter = page.locator('[data-id="books/demo/intro.md"]');
  await chapter.click();
  await page.locator("#source-mode").click();
  const source = page.locator("#source");
  await source.fill(metadata + "未保存の本文\n");
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  // Only the online version offers the remote MCP guide.
  await expect(dialog.locator("#mcp-guide")).toHaveCount(0);
  await dialog.getByLabel("依頼内容").selectOption("rewrite");
  const generate = dialog.getByRole("button", { name: "提案を生成" });
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Claude Console の API キー").fill("test-claude-key");
  const model = dialog.getByLabel("モデル", { exact: true });
  await model.selectOption("anthropic/claude-opus-5-5");
  await expect(dialog.getByLabel("Claude Console の API キー")).toHaveValue("test-claude-key");
  await generate.click();
  const proposal = dialog.getByLabel("提案", { exact: true });
  await expect(proposal).toHaveValue("推敲した本文");
  const progress = dialog.getByRole("status", { name: "推敲の進捗" });
  await expect(progress.getByText("Zenn 記法の修正を依頼中")).toBeVisible();
  await expect(progress.getByText("完了")).toHaveCount(3);
  await dialog.getByText(/^詳細設定/).click();
  await dialog.getByRole("checkbox", { name: /独立レビュー付き/ }).check();
  await dialog.getByLabel("思考深度").selectOption("high");
  await dialog.getByRole("checkbox", { name: /リンク先/ }).check();
  await generate.click();
  const comparison = dialog.getByLabel("比較する提案");
  // The draft and the review were each repaired once.
  await expect(progress.getByText("完了")).toHaveCount(6);
  await expect(progress.getByRole("listitem")).toHaveText([
    /リンク先を取得/,
    /通常案を生成/,
    /Zenn 記法の修正を依頼中/,
    /独立レビュー/,
    /YAML・Zenn 記法を確認/,
    /Zenn 記法の修正を依頼中/,
  ]);
  await expect(dialog.getByText("リンク先を取得")).toBeVisible();
  await expect(dialog.getByText(/追加レビュー 0.8 秒、150 トークン/)).toBeVisible();
  await comparison.selectOption("reviewed");
  await expect(proposal).toHaveValue("レビュー済みの本文");
  await comparison.selectOption("draft");
  await expect(proposal).toHaveValue("推敲した本文");
  await comparison.selectOption("reviewed");
  await expect(source).toHaveValue(metadata + "未保存の本文\n");
  // The replacement is previewed as a diff before it is applied.
  await expect(dialog.getByText(/変更点を確認（\+1 行 \/ −1 行）/)).toBeVisible();
  // Each change is taken or left on its own; with none taken there is nothing to apply.
  const choice = dialog.getByRole("group", { name: "変更 1 の扱い" });
  await choice.getByRole("button", { name: "取り込まない" }).click();
  await expect(
    dialog.getByRole("button", { name: /選んだ 0 件の変更だけを本文に反映/ }),
  ).toBeDisabled();
  await choice.getByRole("button", { name: "取り込む", exact: true }).click();
  await dialog.getByRole("button", { name: "提案で本文を置き換える" }).click();
  await expect(source).toHaveValue(metadata + "レビュー済みの本文\n");
  // Undo would discard later writing, so it disappears once the writer edits.
  const undo = page.locator("#status").getByRole("button", { name: "元に戻す" });
  await expect(undo).toBeVisible();
  await source.fill(metadata + "レビュー済みの本文\n手で追記\n");
  await expect(undo).toHaveCount(0);
  await source.fill(metadata + "レビュー済みの本文\n");

  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  await expect(dialog.getByLabel("Claude Console の API キー")).toHaveValue("");
  await dialog.getByLabel("Claude Console の API キー").fill("test-claude-key");
  await model.selectOption("openai/gpt-6.2-sol");
  await expect(dialog.getByLabel("OpenAI Platform の API キー")).toHaveValue("");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  await dialog.getByLabel("OpenAI Platform の API キー").fill("test-openai-key");
  await generate.click();
  await expect(dialog.getByLabel("提案", { exact: true })).toHaveValue("続きの本文");
  await dialog.getByRole("button", { name: "本文の末尾に追加" }).click();
  await expect(source).toHaveValue(metadata + "レビュー済みの本文\n\n続きの本文\n");

  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  // The model chosen last is remembered.
  await expect(model).toHaveValue("openai/gpt-6.2-sol");
  await model.selectOption("anthropic/claude-sonnet-5-5");
  await dialog.getByLabel("Claude Console の API キー").fill("test-claude-key");
  await generate.click();
  const findings = dialog.getByRole("list", { name: "校正の指摘" }).getByRole("listitem");
  await expect(findings).toHaveCount(2);
  await expect(findings.first()).toContainText("重要度: 高");
  await expect(findings.last()).toContainText("重要度: 中");
  await expect(findings.getByText("要確認")).toHaveCount(0);
  // A quote that occurs twice cannot be placed, so only the first finding can be applied.
  const apply = dialog.getByRole("button", { name: "この修正案を本文に反映" });
  await expect(apply).toHaveCount(1);
  await apply.click();
  await expect(source).toHaveValue(metadata + "レビュー済みの本文\n\n続きの文章\n");
  // One review fix keeps the dialog open; the applied finding no longer offers its button.
  await expect(dialog).toBeVisible();
  await expect(
    findings.first().getByRole("button", { name: "この修正案を本文に反映" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator("#status").getByRole("button", { name: "元に戻す" }).click();
  await expect(source).toHaveValue(metadata + "レビュー済みの本文\n\n続きの本文\n");
  expect(await (await request.get(sourceUrl)).text()).toBe(original);
});

test("ローカル版は Workers AI に Cloudflare のアカウント ID とトークンを入力して使う", async ({
  page,
}) => {
  const accountId = "0123456789abcdef0123456789abcdef";
  const sent: Record<string, unknown>[] = [];
  await page.route("/api/writing-assist", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ contentType: "text/plain", body: "続きの本文" });
  });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await page.locator("#source-mode").click();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  await dialog
    .getByLabel("モデル", { exact: true })
    .selectOption("workers-ai/@cf/openai/gpt-oss-20b");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  const generate = dialog.getByRole("button", { name: "提案を生成" });
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Cloudflare のアカウント ID").fill("not-an-account-id");
  await dialog.getByLabel("Cloudflare の API トークン").fill("cf-token");
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Cloudflare のアカウント ID").fill(accountId);
  await expect(generate).toBeEnabled();
  await generate.click();
  await expect(dialog.getByLabel("提案", { exact: true })).toHaveValue("続きの本文");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    model: "workers-ai/@cf/openai/gpt-oss-20b",
    accountId,
    apiKey: "cf-token",
  });
});

async function openWorkersAi(page: Page) {
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await page.locator("#source-mode").click();
  await page.getByRole("button", { name: "AI 執筆補助" }).click();
  const dialog = page.getByRole("dialog", { name: "AI 執筆補助" });
  await dialog
    .getByLabel("モデル", { exact: true })
    .selectOption("workers-ai/@cf/openai/gpt-oss-20b");
  await dialog.getByLabel("依頼内容").selectOption("continue");
  return dialog;
}

test("ログイン状態の応答が遅れても、先に選んだモデルを初期値に戻さない", async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("/api/cloudflare/status", async (route) => {
    await held;
    await route.fallback();
  });
  const dialog = await openWorkersAi(page);
  const answered = page.waitForResponse("**/api/cloudflare/status");
  answer();
  await answered;
  await expect(dialog.getByText("クライアント未設定")).toBeVisible();
  await expect(dialog.getByLabel("モデル", { exact: true })).toHaveValue(
    "workers-ai/@cf/openai/gpt-oss-20b",
  );
});

test("ローカル版は Cloudflare のクライアントが未設定なら、ログインを無効にして理由を示し、手入力を残す", async ({
  page,
}) => {
  const dialog = await openWorkersAi(page);
  await expect(dialog.getByRole("button", { name: "Cloudflare でログイン" })).toBeDisabled();
  await expect(dialog.getByText("クライアント未設定")).toBeVisible();
  await expect(dialog.getByLabel("Cloudflare のアカウント ID")).toBeVisible();
  await expect(dialog.getByLabel("Cloudflare の API トークン")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "提案を生成" })).toBeDisabled();
});

test("ローカル版は Cloudflare でログインすると、アカウント ID とトークンを入力せずに Workers AI を使える", async ({
  page,
}) => {
  const accountId = "0123456789abcdef0123456789abcdef";
  let signedIn = false;
  const logins: Record<string, unknown>[] = [];
  const sent: Record<string, unknown>[] = [];
  await page.route("/api/cloudflare/status", (route) =>
    route.fulfill({
      json: {
        configured: true,
        signedIn,
        ...(signedIn && { accountId }),
        sessionOnly: false,
      },
    }),
  );
  await page.route("/api/cloudflare/login", async (route) => {
    logins.push(route.request().postDataJSON());
    await route.fulfill({ json: { url: "/cloudflare-authorize" } });
  });
  await page.route("/cloudflare-authorize", (route) => {
    signedIn = true;
    return route.fulfill({ contentType: "text/html", body: "<title>Cloudflare</title>" });
  });
  await page.route("/api/cloudflare/logout", (route) => {
    signedIn = false;
    return route.fulfill({ status: 204 });
  });
  await page.route("/api/writing-assist", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ contentType: "text/plain", body: "続きの本文" });
  });
  let dialog = await openWorkersAi(page);
  const login = dialog.getByRole("button", { name: "Cloudflare でログイン" });
  await expect(login).toBeEnabled();
  await expect(dialog.getByText("あなたのアカウントの Workers AI の枠を使えます")).toBeVisible();
  // The API token fields stay available, folded away.
  await expect(dialog.getByLabel("Cloudflare の API トークン")).toBeHidden();
  await dialog.getByText("API トークンを入力する").click();
  await expect(dialog.getByLabel("Cloudflare の API トークン")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "提案を生成" })).toBeDisabled();
  await login.click();
  await page.waitForURL("/cloudflare-authorize");
  expect(logins).toEqual([{ returnTo: "/books/demo/intro" }]);

  dialog = await openWorkersAi(page);
  await expect(dialog.getByText("Cloudflare にログイン済みです")).toBeVisible();
  await expect(dialog.getByText(accountId)).toBeVisible();
  await expect(dialog.getByText("あなたのアカウントの Workers AI の枠を使います")).toBeVisible();
  const generate = dialog.getByRole("button", { name: "提案を生成" });
  await expect(generate).toBeEnabled();
  await generate.click();
  await expect(dialog.getByLabel("提案", { exact: true })).toHaveValue("続きの本文");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ model: "workers-ai/@cf/openai/gpt-oss-20b" });
  expect(sent[0]).not.toHaveProperty("apiKey");
  expect(sent[0]).not.toHaveProperty("accountId");

  // Typing an API token by hand still works, and half of the pair does not.
  await dialog.getByText("API トークンを入力する").click();
  await dialog.getByLabel("Cloudflare の API トークン").fill("cf-token");
  await expect(generate).toBeDisabled();
  await dialog.getByLabel("Cloudflare のアカウント ID").fill(accountId);
  await expect(generate).toBeEnabled();
  await dialog.getByLabel("Cloudflare の API トークン").fill("");
  await dialog.getByLabel("Cloudflare のアカウント ID").fill("");

  await dialog.getByRole("button", { name: "Cloudflare からログアウト" }).click();
  await expect(dialog.getByRole("button", { name: "Cloudflare でログイン" })).toBeVisible();
  await expect(generate).toBeDisabled();
});

test("ローカル版は Cloudflare のアカウントが複数あるとき、ログイン後に選ばせる", async ({
  page,
}) => {
  const first = "0123456789abcdef0123456789abcdef";
  const second = "fedcba9876543210fedcba9876543210";
  let chosen = "";
  await page.route("/api/cloudflare/status", (route) =>
    route.fulfill({
      json: chosen
        ? { configured: true, signedIn: true, accountId: chosen, sessionOnly: true }
        : {
            configured: true,
            signedIn: false,
            sessionOnly: true,
            accounts: [
              { id: first, name: "個人" },
              { id: second, name: "仕事" },
            ],
          },
    }),
  );
  await page.route("/api/cloudflare/account", async (route) => {
    chosen = route.request().postDataJSON().accountId;
    await route.fulfill({ status: 204 });
  });
  const dialog = await openWorkersAi(page);
  await dialog.getByLabel("Cloudflare のアカウント", { exact: true }).selectOption(second);
  await dialog.getByRole("button", { name: "このアカウントを使う" }).click();
  await expect(dialog.getByText("Cloudflare にログイン済みです")).toBeVisible();
  await expect(dialog.getByText(second)).toBeVisible();
  await expect(dialog.getByText("保存しません")).toBeVisible();
});

test("画面から本と章を作成し章順を登録する", async ({ page, request }) => {
  await page.goto("/");
  await page.locator("#add-book").click();
  await fill(page, { slug: "new-book", title: "新しい技術書" }, "作成");
  await expect(page.locator("#status")).toContainText("本を作成しました");
  await expect(page.getByRole("button", { name: "本を作成", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "記事を作成", exact: true })).toHaveCount(0);
  await page.locator("#add-chapter").click();
  await fill(page, { chapter: "intro", title: "最初の章" }, "追加");
  await expect(page.locator("#status")).toContainText("目次に追加");
  await expect(page.locator("#visual-pane")).toBeVisible();
  expect(await (await request.get("/api/source?id=books/new-book/config.yaml")).text()).toMatch(
    /chapters:\n\s+- intro/,
  );
  const chapter = page.locator('[data-id="books/new-book/intro.md"]').locator("..");
  const access = chapter.getByRole("button", { name: "章を無料公開", exact: true });
  await expect(access).toHaveText("有料");
  await access.click();
  await expect(access).toHaveText("無料公開");
  await page.getByRole("button", { name: "タイトル・公開設定（YAMLヘッダー）" }).click();
  const header = page.locator("#metadata");
  await expect(header).toHaveValue(/free: true/);
  await header.fill(
    (await header.inputValue()).replace("title: 最初の章", "title: 最初の章（改）"),
  );
  await expect(header).toHaveValue(/free: true/);
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  const saved = await (await request.get("/api/source?id=books/new-book/intro.md")).text();
  expect(saved).toContain("title: 最初の章（改）\nfree: true\n");
  await access.click();
  await expect(access).toHaveText("有料");
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(await (await request.get("/api/source?id=books/new-book/intro.md")).text()).toContain(
    "free: false",
  );
  await page.getByRole("button", { name: "本の設定・表紙" }).click();
  await expect(page.locator("#delete-chapter")).toBeVisible();
  await page.locator("#delete-chapter").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "キャンセル" }).click();
  await expect(page.getByTestId("active-file")).toHaveText("books/new-book/intro.md");
  await page.locator("#delete-chapter").click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "章を削除する", exact: true })
    .click();
  await expect(page.getByTestId("active-file")).toHaveText("books/new-book/config.yaml");
  await expect(page.locator("#config-toc-depth")).toHaveValue("2");
  await page.locator("#config-toc-depth").selectOption("1");
  await expect(page.locator("#source")).toHaveValue(/toc_depth: 1/);
  const library = await (await request.get("/api/library")).json();
  expect(library.files).not.toContain("books/new-book/intro.md");
  expect(await (await request.get("/api/source?id=books/new-book/config.yaml")).text()).toContain(
    "chapters: []",
  );
});

test("章を右クリックして有料・無料の切り替えとIDの変更ができる", async ({ page, request }) => {
  await page.goto("/");
  await page.locator("#add-book").click();
  await fill(page, { slug: "menu-book", title: "メニューの本" }, "作成");
  await page.locator("#add-chapter").click();
  await fill(page, { chapter: "intro", title: "最初の章" }, "追加");
  const row = page.locator('[data-id="books/menu-book/intro.md"]');
  const access = row.locator("..").getByRole("button", { name: "章を無料公開", exact: true });
  await expect(access).toHaveText("有料");
  await row.click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "無料公開", exact: true }).click();
  await expect(access).toHaveText("無料公開");
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(await (await request.get("/api/source?id=books/menu-book/intro.md")).text()).toContain(
    "free: true",
  );
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "章のIDを変更", exact: true }).click();
  await fill(page, { to: "start" }, "変更");
  await expect(page.locator("#status")).toContainText("章のIDを変更しました");
  await expect(page.getByTestId("active-file")).toHaveText("books/menu-book/start.md");
  const library = await (await request.get("/api/library")).json();
  expect(library.files).not.toContain("books/menu-book/intro.md");
  expect(await (await request.get("/api/source?id=books/menu-book/config.yaml")).text()).toMatch(
    /chapters:\n\s+- start/,
  );
});

test("Dashboardから記事を作成して保存する", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "記事を作成", exact: true }).click();
  await fill(page, { id: "dashboard-post" }, "作成");
  await expect(page.getByTestId("active-file")).toHaveText("articles/dashboard-post.md");
  await expect(page.getByTestId("save-state")).toHaveText("新規・未保存");
  await expect(page.locator("#print")).toHaveCount(0);
  await page.locator("#save").click();
  await page
    .getByRole("dialog", { name: "保存前チェック", exact: true })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(page.locator("#status")).toHaveText("保存しました");
  expect(await (await request.get("/api/source?id=articles/dashboard-post.md")).text()).toContain(
    "title: 新しい記事",
  );
});

test("Dashboardは未公開の原稿に追加元のブランチを出し、記事のパスから articles/ を省く", async ({
  page,
}) => {
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: ["articles/draft.md", "articles/live.md", "articles/direct.md"],
        articleTitles: {
          "articles/draft.md": "下書き",
          "articles/live.md": "公開済み",
          "articles/direct.md": "直接コミット",
        },
        publicationStatus: {
          "articles/draft.md": false,
          "articles/live.md": true,
          "articles/direct.md": false,
        },
        zenn: "/preview",
        online: false,
        pdf: true,
      },
    }),
  );
  const asked: string[] = [];
  await page.route("**/api/origin-branch?**", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id")!;
    asked.push(id);
    return route.fulfill({
      json: { branch: id === "articles/draft.md" ? "article/new-post" : null },
    });
  });
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  const draft = page.locator('[data-dashboard-id="articles/draft.md"]');
  await expect(draft).toContainText("article/new-post");
  await expect(draft).toContainText("draft.md");
  await expect(draft).not.toContainText("articles/");
  await expect(page.locator('[data-dashboard-id="articles/live.md"]')).not.toContainText(
    "article/",
  );
  await expect(page.locator('[data-dashboard-id="articles/direct.md"]')).toContainText("direct.md");
  expect(asked.sort()).toEqual(["articles/direct.md", "articles/draft.md"]);
});

test("Dashboardのタブで本と記事の一覧を切り替える", async ({ page }) => {
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: ["books/demo/config.yaml", "articles/hello.md"],
        bookTitles: { demo: "共通の本" },
        articleTitles: { "articles/hello.md": "サンプル記事" },
        zenn: "/preview",
        online: false,
        pdf: true,
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator('[data-dashboard-id="books/demo/config.yaml"]')).toBeVisible();
  await expect(page.locator('[data-dashboard-id="articles/hello.md"]')).toHaveCount(0);
  await page.getByRole("tab", { name: /^本/ }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^記事/ })).toBeFocused();
  await expect(page.getByRole("tab", { name: /^記事/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-dashboard-id="articles/hello.md"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: "サンプル記事" })).toBeVisible();
  await page.getByRole("textbox", { name: "記事・本を検索" }).fill("サンプル記事");
  await expect(page.getByRole("heading", { name: "サンプル記事" })).toBeVisible();
  await expect(page.locator('[data-dashboard-id="books/demo/config.yaml"]')).toHaveCount(0);
  await page.getByRole("textbox", { name: "記事・本を検索" }).fill("共通の本");
  await expect(page.getByText("一致する記事・本がありません。")).toBeVisible();
  await page.getByRole("tab", { name: /^本/ }).click();
  await expect(page.locator('[data-dashboard-id="books/demo/config.yaml"]')).toBeVisible();
});

test("Dashboardの記事カードに topics を Badge で出し、多いときは +N にまとめる", async ({
  page,
}) => {
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: ["articles/few.md", "articles/many.md", "articles/none.md"],
        articleTitles: {
          "articles/few.md": "少ない",
          "articles/many.md": "多い",
          "articles/none.md": "なし",
        },
        manuscriptMetadata: {
          "articles/few.md": { type: "tech", topics: ["react"] },
          "articles/many.md": {
            type: "tech",
            topics: ["react", "typescript", "vite", "playwright", "zenn"],
          },
          "articles/none.md": { type: "tech", topics: [] },
        },
        zenn: "/preview",
        online: false,
        pdf: true,
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  const few = page.locator('[data-dashboard-id="articles/few.md"]');
  const many = page.locator('[data-dashboard-id="articles/many.md"]');
  const none = page.locator('[data-dashboard-id="articles/none.md"]');
  await expect(few.locator('[data-slot="badge"]', { hasText: "react" })).toBeVisible();
  await expect(many.locator('[data-slot="badge"]', { hasText: "vite" })).toBeVisible();
  await expect(many.locator('[data-slot="badge"]', { hasText: "playwright" })).toHaveCount(0);
  await expect(many.locator('[data-slot="badge"]', { hasText: "+2" })).toHaveAttribute(
    "title",
    "playwright, zenn",
  );
  await expect(few).not.toContainText("+");
  await expect(none.locator('[data-slot="badge"]')).toHaveCount(1);
  const heights = await Promise.all([few, many, none].map((card) => card.boundingBox()));
  expect(new Set(heights.map((box) => Math.round(box!.height))).size).toBe(1);
});

test("トピックの絞り込みは入力で候補を絞り、複数選択をキーボードだけで切り替える", async ({
  page,
}) => {
  await page.route("**/api/library", (route) =>
    route.fulfill({
      json: {
        files: ["articles/a.md", "articles/b.md", "articles/c.md"],
        articleTitles: { "articles/a.md": "A", "articles/b.md": "B", "articles/c.md": "C" },
        manuscriptMetadata: {
          "articles/a.md": { type: "tech", topics: ["react", "typescript"] },
          "articles/b.md": { type: "tech", topics: ["react", "vite"] },
          "articles/c.md": { type: "tech", topics: ["zenn"] },
        },
        zenn: "/preview",
        online: false,
        pdf: true,
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  const cards = page.locator("[data-dashboard-id] h2");
  await expect(cards).toHaveText(["A", "B", "C"]);
  const input = page.getByRole("combobox", { name: "トピック" });
  const options = page.getByRole("listbox").getByRole("option");

  await input.focus();
  await page.keyboard.type("t");
  await expect(options).toHaveText(["react", "typescript", "vite"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(cards).toHaveText(["A"]);
  await expect(page.getByRole("button", { name: "トピック typescript を外す" })).toBeVisible();

  await page.keyboard.type("vi");
  await expect(options).toHaveText(["vite"]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "トピック vite を外す" })).toBeVisible();
  await expect(cards).toHaveCount(0);
  await expect(page.getByText("一致する記事・本がありません。")).toBeVisible();

  await page.keyboard.type("zzz");
  await expect(page.getByText("該当するトピックがありません。")).toBeVisible();
  await input.fill("");
  await input.press("Backspace");
  await expect(page.getByRole("button", { name: "トピック vite を外す" })).toHaveCount(0);
  await expect(cards).toHaveText(["A"]);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await page.getByRole("button", { name: "トピック typescript を外す" }).click();
  await expect(cards).toHaveText(["A", "B", "C"]);
});

const mobileLibrary = {
  files: Array.from({ length: 8 }, (_, index) => `articles/post-${index + 1}.md`),
  articleTitles: Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [`articles/post-${index + 1}.md`, `記事 ${index + 1}`]),
  ),
  manuscriptMetadata: Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [
      `articles/post-${index + 1}.md`,
      {
        type: index % 2 ? "idea" : "tech",
        topics: index < 4 ? ["react", "typescript", "vite", "playwright"] : ["zenn"],
      },
    ]),
  ),
  publicationStatus: Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [`articles/post-${index + 1}.md`, index < 4]),
  ),
  zenn: "/preview",
  online: false,
  pdf: true,
};

test("スマホ幅では絞り込みをモーダルにまとめ、設定した条件を閉じても保持する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.route("**/api/library", (route) => route.fulfill({ json: mobileLibrary }));
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  const rows = page.locator("[data-dashboard-id] h2");
  await expect(rows).toHaveCount(8);

  // Only the search box and the filter button stay on the page; the list is on the first screen.
  await expect(page.getByRole("combobox", { name: "公開状態" })).toBeHidden();
  await expect(page.getByRole("combobox", { name: "トピック" })).toBeHidden();
  await expect(page.getByRole("textbox", { name: "記事・本を検索" })).toBeVisible();
  const open = page.getByRole("button", { name: "絞り込み", exact: true });
  await expect(open).toBeVisible();
  const first = await page.locator("[data-dashboard-id]").first().boundingBox();
  expect(first!.y + first!.height).toBeLessThanOrEqual(664);

  await open.click();
  const dialog = page.getByRole("dialog", { name: "絞り込み" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "条件をリセット" })).toBeDisabled();
  await dialog.getByRole("combobox", { name: "公開状態" }).click();
  await page.getByRole("option", { name: "公開済み", exact: true }).click();
  await expect(rows).toHaveCount(4);
  await dialog.getByRole("combobox", { name: "トピック" }).fill("vi");
  await page.getByRole("option", { name: "vite" }).click();
  await expect(dialog.getByRole("button", { name: "4 件を表示" })).toBeVisible();
  await dialog.getByRole("button", { name: "4 件を表示" }).click();
  await expect(dialog).toBeHidden();

  // The conditions stay applied and are counted on the button.
  const applied = page.getByRole("button", { name: "絞り込み (2)" });
  await expect(applied).toBeFocused();
  await expect(rows).toHaveText(["記事 1", "記事 2", "記事 3", "記事 4"]);
  await applied.click();
  await expect(dialog.getByRole("combobox", { name: "公開状態" })).toContainText("公開済み");
  await expect(dialog.getByRole("button", { name: "トピック vite を外す" })).toBeVisible();

  await dialog.getByRole("button", { name: "条件をリセット" }).click();
  await expect(rows).toHaveCount(8);
  await expect(dialog.getByRole("combobox", { name: "公開状態" })).toContainText("すべて");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "絞り込み", exact: true })).toBeVisible();
});

test("デスクトップ幅では絞り込みを行内に並べ、絞り込みボタンを出さない", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/api/library", (route) => route.fulfill({ json: mobileLibrary }));
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  await expect(page.getByRole("combobox", { name: "公開状態" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "記事の種類（type）" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "トピック" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^絞り込み/ })).toBeHidden();
});

test("スマホ幅では記事を1行1件のリストにし、行全体を44px以上のタップ領域にする", async ({
  page,
}) => {
  await page.route("**/api/library", (route) => route.fulfill({ json: mobileLibrary }));
  await page.goto("/");
  await page.getByRole("tab", { name: /^記事/ }).click();
  const items = page.locator("[data-dashboard-id]");
  await expect(items).toHaveCount(8);
  const measure = async () =>
    Promise.all((await items.all()).map(async (item) => (await item.boundingBox())!));

  await page.setViewportSize({ width: 1280, height: 800 });
  const cards = await measure();
  await page.setViewportSize({ width: 390, height: 664 });
  const rows = await measure();

  for (const row of rows) {
    expect(row.height).toBeGreaterThanOrEqual(44);
    expect(row.width).toBeGreaterThan(300);
    expect(row.height).toBeLessThan(cards[0]!.height / 2);
  }
  const x = new Set(rows.map((row) => Math.round(row.x)));
  expect(x.size).toBe(1);

  const row = page.locator('[data-dashboard-id="articles/post-1.md"]');
  await expect(row.getByRole("heading", { name: "記事 1" })).toBeVisible();
  await expect(row.locator('[data-slot="badge"]', { hasText: "公開済み" })).toBeVisible();
  await expect(row.locator('[data-slot="badge"]', { hasText: "react" })).toBeVisible();
  await expect(row.locator('[data-slot="badge"]', { hasText: "+1" })).toBeVisible();
  await expect(row.getByText("post-1.md")).toBeHidden();

  // The whole row opens the manuscript, by tap or by keyboard.
  const requested = page.waitForRequest("**/api/source?id=articles%2Fpost-1.md");
  await row.focus();
  await page.keyboard.press("Enter");
  await requested;

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator("[data-dashboard-id]")).toHaveCount(8);
  await expect(row.getByText("post-1.md")).toBeVisible();
});

test("公開状態のフィルターをキーボードで選択・閉じる", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("combobox", { name: "公開状態" });
  const value = trigger.locator('[data-slot="select-value"]');
  await expect(value).toHaveText("すべて");
  await trigger.press("Enter");
  const list = page.getByRole("listbox");
  const published = list.getByRole("option", { name: "公開済み" });
  await expect(list).toBeVisible();
  const [triggerBox, popupBox] = await Promise.all([trigger.boundingBox(), list.boundingBox()]);
  expect(Math.abs(popupBox!.x - triggerBox!.x)).toBeLessThan(triggerBox!.width);
  expect(Math.abs(popupBox!.y - triggerBox!.y)).toBeLessThan(popupBox!.height);
  await page.keyboard.press("ArrowDown");
  await expect(published).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(value).toHaveText("公開済み");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(value).toHaveText("公開済み");
  await expect(trigger).toBeFocused();
});

test("スマホ幅では章をドロワーで選び、保存ボタンを画面上部に固定する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  // The chapter list never takes space above the text; the header shows where the writer is.
  const sidebar = page.locator(".manuscript-sidebar");
  await expect(sidebar).toBeHidden();
  const toggle = page.getByRole("button", { name: /目次・本の設定/ });
  await expect(toggle).toContainText("books/demo/config.yaml");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const drawer = page.getByRole("dialog", { name: "共通の本" });
  await expect(drawer).toBeVisible();
  await expect(drawer.locator(".manuscript-sidebar")).toBeVisible();
  await expect(drawer.locator("#add-chapter")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await drawer.locator('[data-id="books/demo/intro.md"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await expect(drawer).toBeHidden();
  await expect(page.locator('.vditor-wysiwyg [contenteditable="true"]')).toBeVisible();

  // Saving and the chapter list stay in reach after scrolling down through the manuscript.
  await page.mouse.wheel(0, 600);
  await expect(page.locator("#save")).toBeInViewport();
  await expect(toggle).toBeInViewport();
  await expect(page.getByRole("button", { name: "原稿一覧に戻る" })).toBeVisible();
  const width = await page
    .locator("html")
    .evaluate((node) => (node as unknown as { scrollWidth: number }).scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});

test("スマホ幅のドロワーで章を切り替える前に、未保存の変更を確認する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator("#source").fill("未保存の編集");
  const toggle = page.getByRole("button", { name: /目次・本の設定/ });
  await toggle.click();
  const drawer = page.getByRole("dialog", { name: "共通の本" });
  await drawer.locator('[data-id="books/demo/intro.md"]').click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "キャンセル" }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await expect(page.locator("#source")).toHaveValue("未保存の編集");

  await toggle.click();
  await drawer.locator('[data-id="books/demo/intro.md"]').click();
  await confirmation.getByRole("button", { name: "破棄する", exact: true }).click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await expect(drawer).toBeHidden();
});

test("記事の編集画面には記事の一覧を出さず、本の編集画面では目次を使える", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "記事を作成", exact: true }).click();
  await fill(page, { id: "no-sidebar-post" }, "作成");
  await expect(page.getByTestId("active-file")).toHaveText("articles/no-sidebar-post.md");
  await expect(page.locator(".manuscript-sidebar")).toHaveCount(0);
  await expect(page.locator(".outline-toggle")).toHaveCount(0);
  const editor = page.locator(".editor-column");
  const wide = (await editor.boundingBox())!.width;
  expect(wide).toBeGreaterThan(900);

  await page.setViewportSize({ width: 390, height: 664 });
  await expect(page.locator(".manuscript-sidebar")).toHaveCount(0);
  await expect(page.locator(".outline-toggle")).toHaveCount(0);

  await page.getByRole("button", { name: "原稿一覧に戻る" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "破棄する", exact: true })
    .click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.locator(".manuscript-sidebar")).toBeVisible();
  await expect(page.locator('[data-id="books/demo/intro.md"]')).toBeVisible();
});

test("スマホ幅のドロワーから章の追加と無料・有料の切り替えができる", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await page.locator("#add-book").click();
  await fill(page, { slug: "drawer-book", title: "ドロワーの本" }, "作成");
  await page.getByRole("button", { name: /目次・本の設定/ }).click();
  const drawer = page.getByRole("dialog", { name: "ドロワーの本" });
  await drawer.locator("#add-chapter").click();
  await fill(page, { chapter: "first", title: "最初の章" }, "追加");
  await expect(page.getByTestId("active-file")).toHaveText("books/drawer-book/first.md");
  await expect(drawer).toBeHidden();
  await page.getByRole("button", { name: /目次・本の設定/ }).click();
  const access = drawer.getByRole("button", { name: "章を無料公開", exact: true });
  await expect(access).toHaveText("有料");
  await access.click();
  await expect(access).toHaveText("無料公開");
});

test("開いている原稿をURLに反映し、再読み込みと戻る・進むで同じ画面に戻る", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await expect(page).toHaveURL("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");

  await page.reload();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await expect(page.locator('.vditor-wysiwyg [contenteditable="true"]')).toContainText(
    "本文です。",
  );

  await page.goBack();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await page.goForward();
  await expect(page).toHaveURL("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");

  await page.getByRole("button", { name: "原稿一覧に戻る" }).click();
  await expect(page).toHaveURL("/");
});

test("原稿の読み込み中に進む操作をすると、古い読み込みを中止する", async ({ page }) => {
  await page.goto("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await page.locator('[data-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  const isIntroRead = (url: string) => {
    const { pathname, searchParams } = new URL(url);
    return pathname === "/api/source" && searchParams.get("id") === "books/demo/intro.md";
  };
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  const intercepted = deferred();
  const release = deferred();
  await page.route(
    (url) => isIntroRead(url.href),
    async (route) => {
      intercepted.resolve();
      await release.promise;
      await route.abort().catch(() => {});
    },
  );
  try {
    await page.goBack();
    await intercepted.promise;
    const cancelled = page.waitForEvent("requestfailed", (request) => isIntroRead(request.url()));
    await page.goForward();
    await expect(page).toHaveURL("/books/demo/config.yaml");
    await cancelled;
    await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  } finally {
    release.resolve();
  }
});

test("存在しない原稿のURLを開くとダッシュボードに戻す", async ({ page }) => {
  await page.goto("/books/demo/missing");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
  await expect(page.getByText("原稿が見つかりません: books/demo/missing.md")).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("未保存の変更があるとき、戻る操作でも確認を出し、キャンセルすると画面とURLを保つ", async ({
  page,
}) => {
  await page.goto("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  await page.locator('[data-id="books/demo/config.yaml"]').click();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await page.locator("#source").fill("未保存の編集");

  await page.goBack();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "キャンセル" }).click();
  await expect(confirmation).toBeHidden();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await expect(page.locator("#source")).toHaveValue("未保存の編集");

  await page.goBack();
  await confirmation.getByRole("button", { name: "破棄する", exact: true }).click();
  await expect(page).toHaveURL("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
});

test("設定ボタンは設定ページへのリンクで、編集に戻ると未保存の編集が残っている", async ({
  page,
}) => {
  let unloads = 0;
  page.on("dialog", async (dialog) => {
    if (dialog.type() === "beforeunload") unloads++;
    await dialog.dismiss();
  });
  await page.goto("/books/demo/config.yaml");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await page.locator("#source").fill("未保存の編集");

  const link = page.getByRole("link", { name: "設定", exact: true });
  await expect(link).toHaveAttribute("href", "/settings");
  await link.click();
  await expect(page).toHaveURL("/settings");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await expect(page.getByTestId("active-file")).toBeHidden();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.getByRole("link", { name: "編集に戻る" }).click();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/config.yaml");
  await expect(page.locator("#source")).toHaveValue("未保存の編集");
  expect(unloads).toBe(0);

  await link.click();
  await page.goBack();
  await expect(page).toHaveURL("/books/demo/config.yaml");
  await expect(page.locator("#source")).toHaveValue("未保存の編集");
});

test("設定ページを直接開いて再読み込みでき、設定は再読み込み後も残る", async ({ page }) => {
  await page.goto("/settings");
  const layout = page.getByLabel("PCでのプレビュー");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "表示設定" })).toBeVisible();
  await layout.selectOption("side");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await expect(page.getByRole("status").first()).toHaveText("保存しました");
  await page.reload();
  await expect(page).toHaveURL("/settings");
  await expect(layout).toHaveValue("side");
  await layout.selectOption("modal");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();

  await page.getByRole("link", { name: "編集に戻る" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "原稿一覧", exact: true })).toBeVisible();
});

test("設定リンクを修飾キーつきでクリックすると、新しいタブで設定ページを開く", async ({
  page,
  context,
}) => {
  await page.goto("/books/demo/intro");
  await expect(page.getByTestId("active-file")).toHaveText("books/demo/intro.md");
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "設定", exact: true }).click({ modifiers: ["Shift"] });
  const other = await opened;
  await other.waitForLoadState();
  expect(new URL(other.url()).pathname).toBe("/settings");
  await expect(other.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await expect(page).toHaveURL("/books/demo/intro");
  await other.close();
});

test("スマホ幅でも設定ページを横にはみ出さず操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "ワークスペース設定" })).toBeVisible();
  await page.getByLabel("PCでのプレビュー").selectOption("side");
  await expect(page.getByLabel("PCでのプレビュー")).toHaveValue("side");
  expect(await page.locator("html").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByLabel("PCでのプレビュー").selectOption("modal");
  await page.getByRole("link", { name: "編集に戻る" }).click();
  await expect(page).toHaveURL("/");
});

test("画像を挿入するとき、パソコンのファイルを選んでリポジトリの images に保存できる", async ({
  page,
  request,
}) => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await expect(page.locator('.vditor-wysiwyg [contenteditable="true"]')).toContainText(
    "本文です。",
  );

  await page.locator("#insert-image").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "挿入" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#status")).toContainText("画像のファイルか、画像のパスまたはURL");

  await page.locator("#insert-image").click();
  await dialog
    .locator("#field-file")
    .setInputFiles({ name: "アップロード 試験.PNG", mimeType: "image/png", buffer: png });
  await dialog.locator("#field-alt").fill("アップロードした画像");
  await dialog.getByRole("button", { name: "挿入" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.locator("#status")).toContainText("/images/image.png");
  await expect(page.locator('.vditor-wysiwyg img[src*="/images/image.png"]')).toHaveCount(1);
  const saved = await request.get("/images/image.png");
  expect(saved.status()).toBe(200);
  expect(Buffer.from(await saved.body()).equals(png)).toBe(true);

  await page.locator("#insert-image").click();
  await dialog
    .locator("#field-file")
    .setInputFiles({ name: "text.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await dialog.getByRole("button", { name: "挿入" }).click();
  await expect(page.locator("#status")).toContainText("PNG・JPEG・GIF・WebP");
});
