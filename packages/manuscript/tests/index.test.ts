import { expect, test } from "vite-plus/test";
import {
  checkSuggestion,
  notationProblem,
  splitManuscript,
  protectMarkdown,
  restoreMarkdown,
  printMarkdown,
} from "../src/index.ts";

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

test("コロンの数で入れ子を閉じ、後の段落を保護しない", () => {
  const raw = "::::details 題\n:::message\n注意\n:::\n```md\n::::\n```\n::::\n";
  const { markdown, blocks } = protectMarkdown(raw + "後の段落\n", "fixture");
  expect(blocks).toEqual([{ id: "zenn-studio-fixture-0", raw }]);
  expect(markdown).toContain("後の段落");
  expect(restoreMarkdown(markdown, blocks)).toContain(raw);
  expect(restoreMarkdown(markdown, blocks)).toContain("後の段落");
  expect(printMarkdown("::::details 題\n:::message\n注意\n:::\n::::\n後の段落")).toBe(
    "**題**\n\n注意\n\n\n後の段落",
  );
});

test("画像サイズと埋め込みの判定は複数の記法を含む行でも維持する", () => {
  const sized = "余白 =1、![説明](cover.png =240x150)\n";
  const ordinary = "![説明](cover.png)\n";
  expect(protectMarkdown(ordinary + "\n" + sized, "fixture").blocks).toEqual([
    { id: "zenn-studio-fixture-0", raw: sized },
  ]);
  expect(
    printMarkdown(
      "前 @[card](https://example.com) ／ @[空](https://) ／ @[code](http://example.org) 後",
    ),
  ).toBe("前 card: https://example.com ／ @[空](https://) ／ code: http://example.org 後");
});

test("CRLFのコードフェンス内を保持し、ファイル名だけを取り除く", () => {
  const source =
    "```md:a.md\r\n:::message\r\nx\r\n:::\r\n```\r\n```ts:src/a.ts\r\nconst x = 1;\r\n```\r\n";
  expect(printMarkdown(source)).toBe(source.replace("md:a.md", "md").replace("ts:src/a.ts", "ts"));
});

test("推敲の提案はZennブロックを同じ順序で保持したときだけ受け付ける", () => {
  const original = "導入\n\n:::message\n注意\n:::\n\n@[card](https://example.com)\n";
  const kept = "改稿した導入\n\n:::message\n注意\n:::\n\n@[card](https://example.com)\n";
  expect(checkSuggestion(original, kept, { preserveNotation: true })).toEqual({ text: kept });
  const swapped = "@[card](https://example.com)\n\n:::message\n注意\n:::\n";
  expect(checkSuggestion(original, swapped, { preserveNotation: true })).toEqual({
    failure: "zenn-notation",
  });
  expect(checkSuggestion(original, "続き", { preserveNotation: false })).toEqual({ text: "続き" });
  expect(
    checkSuggestion(original, "---\ntitle: x\n---\n本文", { preserveNotation: false }),
  ).toEqual({ failure: "yaml-header" });
});

test("目印が残った提案は復元してから検証し、問題の目印を説明する", () => {
  const original = "導入\n\n:::message\n注意\n:::\n";
  const { markdown, blocks } = protectMarkdown(original, "t");
  const checked = checkSuggestion(original, markdown.replace("導入", "改稿"), {
    preserveNotation: true,
    blocks,
  });
  expect("text" in checked && checked.text).toMatch(/^改稿\n+:::message\n注意\n:::$/);
  expect(notationProblem(blocks, "改稿")).toBe(`目印 ${blocks[0].id} がありません。`);
  expect(notationProblem(blocks, markdown + markdown)).toBe(
    `目印 ${blocks[0].id} が2回出てきます。`,
  );
});
