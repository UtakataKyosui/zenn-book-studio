import { expect, test } from "vite-plus/test";
import { savedLibraryChange } from "../../src/client/lib/library-refresh.ts";

const saved = { createdFile: false, createdPrintSettings: false };

test("既存の章の本文だけを保存したときは一覧を取り直さない", () => {
  expect(savedLibraryChange({ id: "books/demo/intro.md", ...saved })).toBe(false);
  expect(savedLibraryChange({ id: "books/demo/print.yaml", ...saved })).toBe(false);
});

test("記事・本の設定を保存したときは一覧を取り直す", () => {
  expect(savedLibraryChange({ id: "articles/a.md", ...saved })).toBe(true);
  expect(savedLibraryChange({ id: "books/demo/config.yaml", ...saved })).toBe(true);
});

test("ファイルが増えるときは一覧を取り直す", () => {
  expect(savedLibraryChange({ id: "books/demo/intro.md", ...saved, createdFile: true })).toBe(true);
  expect(
    savedLibraryChange({ id: "books/demo/intro.md", ...saved, createdPrintSettings: true }),
  ).toBe(true);
});
