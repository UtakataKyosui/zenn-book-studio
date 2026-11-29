import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { bookTitles } from "../src/shared/book-titles.ts";

test("config.yamlのtitleを本のslugごとに返し、読めない本は省く", async () => {
  const sources: Record<string, string> = {
    "books/a/config.yaml": "title: 本A\nchapters: []\n",
    "books/b/config.yaml": "chapters: []\n",
    "books/c/config.yaml": ": : invalid",
  };
  const result = await bookTitles(
    [...Object.keys(sources), "books/a/intro.md", "articles/x.md"],
    (id) => sources[id]!,
  );
  assert.deepEqual(result, { a: "本A" });
});
