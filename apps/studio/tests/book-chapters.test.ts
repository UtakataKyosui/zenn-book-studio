import { expect, test } from "vite-plus/test";
import { orderLibraryFiles } from "../src/shared/book-chapters.ts";

const files = [
  "articles/z.md",
  "books/a/a.md",
  "books/a/b.md",
  "books/a/c.md",
  "books/a/draft.md",
  "books/a/config.yaml",
  "books/a/print.yaml",
];
const chapters = (ids: string[]) =>
  ids.filter((id) => id.startsWith("books/a/") && id.endsWith(".md"));

test("本の章をconfig.yamlのchaptersの上から順に並べ、未登録の原稿を後ろに置く", async () => {
  const ordered = await orderLibraryFiles(
    files,
    () => "title: 本\nchapters:\n  - c\n  - a\n  - b\n",
  );
  expect(chapters(ordered)).toEqual([
    "books/a/c.md",
    "books/a/a.md",
    "books/a/b.md",
    "books/a/draft.md",
  ]);
  expect(
    ordered
      .filter((id) => id.startsWith("books/a/"))
      .slice(0, 2)
      .sort(),
  ).toEqual(["books/a/config.yaml", "books/a/print.yaml"]);
});

test("titleがないなどconfig.yamlに不備があっても、chaptersの順を保つ", async () => {
  const ordered = await orderLibraryFiles(files, () => "chapters:\n  - c\n  - a\n  - b\n");
  expect(chapters(ordered)).toEqual([
    "books/a/c.md",
    "books/a/a.md",
    "books/a/b.md",
    "books/a/draft.md",
  ]);
});

test("YAMLが壊れているときは、章の順を決めずに原稿をそのまま返す", async () => {
  const ordered = await orderLibraryFiles(files, () => "title: [\nchapters: c");
  expect(ordered.toSorted()).toEqual(files.toSorted());
  expect(chapters(ordered)).toEqual(chapters(files));
});
