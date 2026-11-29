import { test, expect } from "vite-plus/test";
import { articleTitles } from "../src/shared/article-titles.ts";

test("reads YAML article titles and omits missing, invalid, or unreadable metadata", async () => {
  const sources: Record<string, string> = {
    "articles/quoted.md": '---\ntitle: "記事: タイトル"\n---\n本文',
    "articles/multiline.md": "---\r\ntitle: >-\r\n  複数行の\r\n  タイトル\r\n---\r\n本文",
    "articles/empty.md": '---\ntitle: " "\n---\n',
    "articles/number.md": "---\ntitle: 42\n---\n",
    "articles/plain.md": "本文\n---\ntitle: 本文中のタイトル\n---\n",
    "articles/invalid.md": "---\ntitle: [\n---\n",
    "books/demo/intro.md": "---\ntitle: 章\n---\n",
  };
  const result = await articleTitles(
    [...Object.keys(sources), "articles/unreadable.md"],
    async (id) => {
      if (!(id in sources)) throw Error("unreadable");
      return sources[id]!;
    },
  );
  expect(result).toEqual({
    "articles/quoted.md": "記事: タイトル",
    "articles/multiline.md": "複数行の タイトル",
  });
});
