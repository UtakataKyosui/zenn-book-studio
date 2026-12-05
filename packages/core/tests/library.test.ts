import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary, renderBookPdf, renderZenn } from "../src/index.ts";
import { parseBookConfig } from "../src/config.ts";

test("書籍設定はZennの章名の形式で読み込み、下書きの公開情報は任意とする", () => {
  assert.deepEqual(parseBookConfig("title: 本\nchapters: [2.intro, next]").chapters, [
    "2.intro",
    "next",
  ]);
  assert.throws(() => parseBookConfig("title: 本\nchapters: [intro.md]"), /\.md/);
  assert.throws(() => parseBookConfig("title: 本\nchapters: [../intro]"), /章名/);
});

test("原稿を作成・更新し、Zenn HTMLと本のPDFを出力する", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const lib = openLibrary(dir);
  lib.save("books/demo/config.yaml", "title: 試し刷り\nchapters: [intro]", null);
  const id = "books/demo/intro.md";
  lib.save(id, "---\ntitle: はじめに\n---\n\n初稿", null);
  const old = lib.read(id);
  lib.save(id, old + "\n\n## 改稿\n", old);
  assert.throws(() => lib.save(id, old, old), /更新/);
  assert.deepEqual(lib.list(), ["books/demo/config.yaml", id]);
  assert.match(await renderZenn(lib.read(id)), /<h2/);
  assert.equal(
    Buffer.from(await renderBookPdf(lib, "demo"))
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
});

test("本のIDを変更すると章ごと移り、衝突や不正なIDは拒否する", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const lib = openLibrary(dir);
  lib.createBook("demo", "本");
  lib.createChapter("demo", "intro", "はじめに");
  lib.createBook("other", "別の本");
  assert.throws(() => lib.renameBook("demo", "other"), /既に/);
  assert.throws(() => lib.renameBook("missing", "next"), /見つかりません/);
  assert.throws(() => lib.renameBook("demo", "../escape"), /正しくありません/);
  lib.renameBook("demo", "next");
  assert.deepEqual(lib.list(), [
    "books/next/config.yaml",
    "books/next/intro.md",
    "books/other/config.yaml",
  ]);
});

test("BOM・CRLF付きのYAMLヘッダーもHTMLから除く", async () => {
  const body = "本文\n";
  const expected = await renderZenn(body);
  for (const newline of ["\n", "\r\n"]) {
    for (const bom of ["", "\uFEFF"]) {
      assert.equal(
        await renderZenn(bom + ["---", "title: T", "---", ""].join(newline) + body),
        expected,
      );
    }
  }
});
