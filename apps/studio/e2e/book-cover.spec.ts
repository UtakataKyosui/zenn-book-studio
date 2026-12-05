import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

for (const online of [false, true]) {
  test(`${online ? "オンライン" : "ローカル"}版で表紙の追加・プレビュー・差し替えとDashboard表示ができる`, async ({
    page,
  }) => {
    const book = online ? "cover-online" : "cover-local";
    const title = `表紙の本-${book}`;
    let revision: string | null = null;
    let image: Buffer | null = null;
    if (online) {
      await page.route("**/api/session", (route) =>
        route.fulfill({
          json: {
            online: true,
            login: "author",
            repo: "author/manuscripts",
            branch: "feature/draft",
          },
        }),
      );
      await page.route("**/api/library", (route) =>
        route.fulfill({
          json: {
            files: [`books/${book}/config.yaml`],
            online: true,
            zenn: "",
            bookTitles: { [book]: title },
            bookCovers: revision ? { [book]: revision } : {},
          },
        }),
      );
      await page.route("**/api/source?**", (route) =>
        route.fulfill({ body: `title: ${title}\nchapters: []\n` }),
      );
      await page.route("**/api/book-cover?**", (route) => {
        const data = route.request().postDataJSON();
        expect(data.original).toBe(revision);
        image = Buffer.from(data.image, "base64");
        revision = revision ? "second" : "first";
        return route.fulfill({ body: "表紙を保存しました" });
      });
      await page.route("**/manuscripts/books/**/cover.png?**", (route) =>
        image
          ? route.fulfill({ body: image, contentType: "image/png" })
          : route.fulfill({ status: 404 }),
      );
    } else {
      await page.request.post("/api/books", {
        headers: { Origin: "http://127.0.0.1:44310" },
        data: { slug: book, title },
      });
    }
    await page.goto("/");
    const card = page.locator(`[data-dashboard-id="books/${book}/config.yaml"]`);
    await expect(card.locator("img")).toHaveCount(0);
    await card.click();
    const cover = page.getByRole("region", { name: "本の表紙", exact: true });
    await expect(cover).toContainText("cover.png はありません");
    const fixture = await readFile(
      new URL("../node_modules/vditor/dist/images/emoji/b3log.png", import.meta.url),
    );
    await cover
      .locator('input[type="file"]')
      .setInputFiles({ name: "any-name.png", mimeType: "image/png", buffer: fixture });
    await expect(cover).toContainText("まだ保存されていません");
    await cover.getByRole("button", { name: "表紙をプレビュー", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "表紙プレビュー", exact: true });
    await expect(preview.getByRole("img", { name: "表紙の拡大プレビュー" })).toBeVisible();
    await preview.getByRole("button", { name: "Close", exact: true }).click();
    await cover.getByRole("button", { name: "表紙を保存", exact: true }).click();
    await expect(cover).toContainText("cover.png があります");
    await page.getByRole("button", { name: "原稿一覧に戻る", exact: true }).click();
    await expect(card.getByRole("img", { name: `${title}の表紙` })).toBeVisible();
    await expect
      .poll(() =>
        card
          .locator("img")
          .evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth),
      )
      .toBeGreaterThan(0);
    await card.click();
    const replacement = await readFile(new URL("../public/icon-192.png", import.meta.url));
    await cover
      .locator('input[type="file"]')
      .setInputFiles({ name: "replacement.png", mimeType: "image/png", buffer: replacement });
    await expect(cover).toContainText("まだ保存されていません");
    await cover.getByRole("button", { name: "表紙を保存", exact: true }).click();
    await expect(cover.getByRole("status")).toContainText("表紙を保存しました");
    await expect
      .poll(() =>
        cover
          .getByRole("img", { name: "本の表紙", exact: true })
          .evaluate((node) => (node as unknown as { naturalWidth: number }).naturalWidth),
      )
      .toBe(192);
  });
}

test("表紙がない本は、タイトルから500x700の比率のPNGを生成して保存できる", async ({ page }) => {
  const book = "cover-generated";
  const title = "表紙をつくる本";
  await page.request.post("/api/books", {
    headers: { Origin: "http://127.0.0.1:44310" },
    data: { slug: book, title },
  });
  await page.goto("/");
  await page.locator(`[data-dashboard-id="books/${book}/config.yaml"]`).click();
  const cover = page.getByRole("region", { name: "本の表紙", exact: true });
  await expect(cover).toContainText("cover.png はありません");
  await cover.getByRole("button", { name: "タイトルから表紙を生成", exact: true }).click();
  await expect(cover).toContainText("まだ保存されていません");
  const image = cover.getByRole("img", { name: "本の表紙", exact: true });
  await expect
    .poll(() =>
      image.evaluate((node) => {
        const { naturalWidth, naturalHeight } = node as unknown as {
          naturalWidth: number;
          naturalHeight: number;
        };
        return `${naturalWidth}x${naturalHeight}`;
      }),
    )
    .toBe("1000x1400");
  await cover.getByRole("button", { name: "表紙を保存", exact: true }).click();
  await expect(cover).toContainText("cover.png があります");
  await expect(
    cover.getByRole("button", { name: "タイトルから表紙を生成", exact: true }),
  ).toHaveCount(0);
  const saved = await page.request.get(`/manuscripts/books/${book}/cover.png`);
  expect(saved.ok()).toBe(true);
  expect((await saved.body()).subarray(1, 4).toString()).toBe("PNG");
});
