import { expect, test } from "vite-plus/test";
import { splitManuscript, protectMarkdown, restoreMarkdown, printMarkdown } from "../src/index.ts";

test("YAMLヘッダーは改行と未知の設定を含めて保持する", () => {
  const metadata = '---\r\ntitle: "章"\r\ncustom: true\r\n---\r\n';
  expect(splitManuscript(metadata + "\n本文")).toEqual({ metadata, body: "\n本文" });
  expect(splitManuscript("本文")).toEqual({ metadata: "", body: "本文" });
});

test("Zennブロックを保護して本文の編集後も元の記法を復元する", () => {
  const raw =
    ":::details 詳細\n:::message alert\n注意\n:::\n```js:demo.js\nconsole.log(1)\n```\n:::\n";
  const { markdown, blocks } = protectMarkdown(
    "導入\n\n" + raw + "\n@[youtube](https://youtu.be/example)\n",
    "fixture",
  );
  expect(blocks).toHaveLength(2);
  const restored = restoreMarkdown(markdown.replace("導入", "**改稿**"), blocks);
  expect(restored).toContain(raw);
  expect(restored).toContain("@[youtube](https://youtu.be/example)");
  expect(restored).toContain("**改稿**");
  expect(() => restoreMarkdown(markdown.replace(blocks[0].id, "deleted"), blocks)).toThrow(/保護/);
});

test("コード例の中のZenn記法はそのまま扱う", () => {
  const source = "```md\n:::message\nサンプル\n:::\n```\n";
  expect(protectMarkdown(source, "fixture")).toEqual({ markdown: source, blocks: [] });
  expect(printMarkdown(source)).toBe(source);
});

test("紙面ではWeb専用の囲みを本文にし埋め込みをURLにする", () => {
  const source =
    "---\ntitle: 章\n---\n:::details 補足\n本文\n:::\n@[youtube](https://youtu.be/example)\n```js:example.js\nconst x = 1;\n```";
  const result = printMarkdown(source);
  expect(result).toMatch(/\*\*補足\*\*/);
  expect(result).toMatch(/youtube: https:\/\/youtu.be\/example/);
  expect(result).toMatch(/```js\n/);
  expect(result).not.toMatch(/:::/);
  expect(splitManuscript(result).metadata).toBe(splitManuscript(source).metadata);
});
