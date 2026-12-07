import { devices, expect, test, type Page } from "@playwright/test";

// Chromium emulates the phones; each device's own engine is not used.
const { defaultBrowserType: _iphoneBrowser, ...iPhone } = devices["iPhone 13"];
const { defaultBrowserType: _pixelBrowser, ...pixel } = devices["Pixel 7"];

const bubble = (page: Page) => page.getByTestId("selection-format-bubble");
const surface = (page: Page) => page.locator('.vditor-wysiwyg [contenteditable="true"]');

async function openChapter(page: Page) {
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').tap();
  await page.getByRole("button", { name: /目次・本の設定/ }).tap();
  await page
    .getByRole("dialog", { name: "共通の本" })
    .locator('[data-id="books/demo/intro.md"]')
    .tap();
  await expect(surface(page)).toContainText("本文です。");
}

// e2e is type-checked without the DOM library; these are the browser APIs the helpers read.
interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface BrowserNode {
  textContent: string | null;
}
interface BrowserRange {
  setStart(node: BrowserNode, offset: number): void;
  setEnd(node: BrowserNode, offset: number): void;
  selectNodeContents(node: BrowserNode): void;
  getClientRects(): Rect[];
}
interface BrowserSelection {
  removeAllRanges(): void;
  addRange(range: BrowserRange): void;
  getRangeAt(index: number): BrowserRange;
}
interface BrowserDocument {
  querySelector(selector: string): (BrowserNode & { focus(): void }) | null;
  createRange(): BrowserRange;
  createTreeWalker(root: BrowserNode, filter: number): { nextNode(): BrowserNode | null };
  getSelection(): BrowserSelection;
}
type BrowserGlobal = { document: BrowserDocument };

const SHOW_TEXT = 4;

/** Selects `text` in the editor the way a long press does: through the document selection. */
async function select(page: Page, text: string) {
  await page.evaluate(
    ([target, showText]) => {
      const { document } = globalThis as unknown as BrowserGlobal;
      const root = document.querySelector('.vditor-wysiwyg [contenteditable="true"]')!;
      const walker = document.createTreeWalker(root, Number(showText));
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent!.indexOf(target);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + target.length);
        root.focus();
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return;
      }
      throw new Error(`not found: ${target}`);
    },
    [text, String(SHOW_TEXT)],
  );
}

async function selectContents(page: Page, selector: string) {
  await page.evaluate((target) => {
    const { document } = globalThis as unknown as BrowserGlobal;
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(target)!);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, selector);
}

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).first().boundingBox();
  if (!rect) throw new Error(`no box: ${selector}`);
  return rect;
}

async function selectionBox(page: Page) {
  return page.evaluate(() => {
    const { document } = globalThis as unknown as BrowserGlobal;
    const rects = document.getSelection().getRangeAt(0).getClientRects();
    const first = rects[0];
    const last = rects[rects.length - 1];
    return { top: first.top, bottom: last.bottom, left: first.left, right: last.right };
  });
}

for (const [name, device] of [
  ["iPhone 13", iPhone],
  ["Pixel 7", pixel],
] as const) {
  test.describe(name, () => {
    test.use(device);

    test("文字列を選択すると、選択範囲の下に書式の Tooltip が出て書式を適用できる", async ({
      page,
    }) => {
      await openChapter(page);
      await expect(bubble(page)).toHaveCount(0);
      await select(page, "本文です");
      await expect(bubble(page)).toBeVisible();
      await expect(bubble(page)).toHaveAttribute("data-placement", "below");

      const selection = await selectionBox(page);
      const tooltip = await box(page, '[data-testid="selection-format-bubble"]');
      expect(tooltip.y).toBeGreaterThan(selection.bottom);
      const viewport = page.viewportSize()!;
      expect(tooltip.x).toBeGreaterThanOrEqual(0);
      expect(tooltip.x + tooltip.width).toBeLessThanOrEqual(viewport.width);

      await bubble(page).getByRole("button", { name: "太字" }).tap();
      await expect(surface(page).locator("strong, b")).toHaveText("本文です");
      await expect(bubble(page)).toBeVisible();

      await select(page, "本文です");
      await bubble(page).getByRole("button", { name: "斜体" }).tap();
      await expect(surface(page).locator("em, i")).toHaveText("本文です");

      await select(page, "本文です");
      await bubble(page).getByRole("button", { name: "取り消し線" }).tap();
      await expect(surface(page).locator("s, strike")).toHaveText("本文です");

      await select(page, "本文です");
      await bubble(page).getByRole("button", { name: "インラインコード" }).tap();
      await expect(surface(page).locator("code").filter({ hasText: "本文です" })).toHaveCount(1);
    });

    test("リンクを付ける入力欄が開く", async ({ page }) => {
      await openChapter(page);
      await select(page, "です。");
      await bubble(page).getByRole("button", { name: "リンク" }).tap();
      await expect(page.locator(".vditor-panel").locator("input").first()).toBeVisible();
      await expect(bubble(page)).toHaveCount(0);
      await expect(surface(page).locator("a")).toHaveText("です。");
    });

    test("選択を解除すると Tooltip は消える", async ({ page }) => {
      await openChapter(page);
      await select(page, "本文です");
      await expect(bubble(page)).toBeVisible();
      await page.evaluate(() =>
        (globalThis as unknown as BrowserGlobal).document.getSelection().removeAllRanges(),
      );
      await expect(bubble(page)).toHaveCount(0);
    });

    test("エディタの外の選択と Zenn 記法のブロックの選択では消える", async ({ page }) => {
      await openChapter(page);
      await select(page, "本文です");
      await expect(bubble(page)).toBeVisible();
      await selectContents(page, '[data-testid="active-file"]');
      await expect(bubble(page)).toHaveCount(0);

      await select(page, "本文です");
      await expect(bubble(page)).toBeVisible();
      await selectContents(page, ".vditor-wysiwyg [data-zenn-preserved] code");
      await expect(bubble(page)).toHaveCount(0);
    });

    test("キーボードで見える範囲が縮んだら、見える範囲の中へ置き直す", async ({ page }) => {
      await openChapter(page);
      await select(page, "本文です");
      await expect(bubble(page)).toBeVisible();
      const selection = await selectionBox(page);
      // Shrink the layout viewport to just below the selection, as the on-screen keyboard does.
      const height = Math.round(selection.bottom + 40);
      await page.setViewportSize({ width: page.viewportSize()!.width, height });
      await expect(bubble(page)).toHaveAttribute("data-placement", "above");
      const tooltip = await box(page, '[data-testid="selection-format-bubble"]');
      const moved = await selectionBox(page);
      expect(tooltip.y + tooltip.height).toBeLessThanOrEqual(moved.top);
      expect(tooltip.y).toBeGreaterThanOrEqual(0);
    });
  });
}

test("ポインタが細かいデスクトップでも、選択範囲の上に書式の Tooltip が出る", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await page.locator('[data-id="books/demo/intro.md"]').click();
  await expect(surface(page)).toContainText("本文です。");
  await expect(bubble(page)).toHaveCount(0);
  await select(page, "本文です");
  await expect(bubble(page)).toBeVisible();
  await expect(bubble(page)).toHaveAttribute("data-placement", "above");
  const selection = await selectionBox(page);
  const tooltip = await box(page, '[data-testid="selection-format-bubble"]');
  expect(tooltip.y + tooltip.height).toBeLessThanOrEqual(selection.top);

  await bubble(page).getByRole("button", { name: "太字" }).click();
  await expect(surface(page).locator("strong, b")).toHaveText("本文です");
});

test.describe("選択した文字を * と ` で囲む", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
    await page.locator('[data-id="books/demo/intro.md"]').click();
    await expect(surface(page)).toContainText("本文です。");
  });

  test("WYSIWYG では * で斜体、` でインラインコードになる", async ({ page }) => {
    await select(page, "本文です");
    await page.keyboard.press("*");
    await expect(surface(page).locator("em, i")).toHaveText("本文です");

    await select(page, "。");
    await page.keyboard.press("`");
    await expect(surface(page).locator("code").filter({ hasText: "。" })).toHaveCount(1);
  });

  test("Markdown ソースでは選択した文字の両端に同じ文字が付く", async ({ page }) => {
    await page.locator("#source-mode").click();
    const source = page.getByLabel("原稿ソース");
    await source.evaluate((element) => {
      const area = element as unknown as {
        value: string;
        focus(): void;
        setSelectionRange(start: number, end: number): void;
      };
      const start = area.value.indexOf("本文です");
      area.focus();
      area.setSelectionRange(start, start + 4);
    });
    await page.keyboard.press("*");
    await expect(source).toHaveValue(/\*本文です\*/);
    await page.keyboard.press("*");
    await expect(source).toHaveValue(/\*\*本文です\*\*/);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(source).toHaveValue(/\*本文です\*/);
  });
});
