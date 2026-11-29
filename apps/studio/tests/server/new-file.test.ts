import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { newFilePattern, templateFor } from "../../src/client/lib/api.ts";

test("新規ファイル名の検証が保存可能なパスと一致する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-names-"));
  try {
    const library = openLibrary(root);
    for (const id of [
      "articles/chapter_1.md",
      "books/book_1/chapter-1.md",
      "books/book_1/config.yaml",
      "books/book_1/print.yaml",
    ]) {
      assert.ok(newFilePattern.test(id));
      library.save(id, id.endsWith("print.yaml") ? "size: B5\n" : templateFor(id), null);
    }
    for (const id of [
      "articles/chapterA.md",
      "books/bookA/chapter.md",
      "articles/_chapter.md",
      "articles/../x.md",
    ]) {
      assert.ok(!newFilePattern.test(id));
      assert.throws(() => library.save(id, templateFor(id), null), /パス/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
