import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { browserBook } from "../src/browser.ts";

test("ブラウザ組版は章順・日本語・紙面設定・参照形式の画像を保持する", () => {
  const book = browserBook(
    {
      "books/demo/config.yaml": "title: 日本語の本\nchapters: [next, intro]\n",
      "books/demo/print.yaml": "size: A5\nauthor: 著者\ncolophon: 発行元\n",
      "books/demo/intro.md": "---\ntitle: はじめに\n---\n\n本文\n",
      "books/demo/next.md":
        "---\ntitle: 続き\n---\n\n![画像][pic]\n\n[pic]: ../../images/sample.png\n\n![外部](https://example.com/image.png)\n",
    },
    "demo",
  );
  assert.match(book.source, /width: 148mm, height: 210mm/);
  assert.ok(book.source.indexOf("続き") < book.source.indexOf("はじめに"));
  assert.match(book.source, /日本語の本/);
  assert.match(book.source, /著者/);
  assert.deepEqual(book.images, { "images/sample.png": "/images/0.png" });
  assert.match(book.source, /image\("\/images\/0.png"/);
});

test("ブラウザ組版は不足原稿・不正な本ID・サーバーのフォント指定を拒否する", () => {
  assert.throws(() => browserBook({}, "../other"), /ID/);
  assert.throws(
    () => browserBook({ "books/demo/config.yaml": "title: 本\nchapters: [missing]" }, "demo"),
    /見つかりません/,
  );
  assert.throws(
    () =>
      browserBook(
        {
          "books/demo/config.yaml": "title: 本\nchapters: []",
          "books/demo/print.yaml": "fontDir: fonts",
        },
        "demo",
      ),
    /fontDir/,
  );
});

test("番号付きチャプターは数値順に並び、重複slugと章に含まれない原稿は組版から外れる", () => {
  const book = browserBook(
    {
      "books/demo/config.yaml": "title: 番号付きの本\n",
      "books/demo/10.last.md": "最後の本文",
      "books/demo/2.first.md": "最初の本文",
      "books/demo/3.first.md": "重複の本文",
      "books/demo/draft.md": "下書きの本文",
      "books/other/1.other.md": "別の本の本文",
    },
    "demo",
  );
  assert.ok(book.source.indexOf("最初の本文") < book.source.indexOf("最後の本文"));
  assert.doesNotMatch(book.source, /重複の本文|下書きの本文|別の本の本文/);
});

test("a cover replaces the generated title page and enters the browser image mapping", () => {
  const files = { "books/demo/config.yaml": "title: 表紙付きの本\nchapters: []\n" };
  const covered = browserBook(files, "demo", { cover: true });
  assert.deepEqual(covered.images, { "books/demo/cover.png": "/images/0.png" });
  assert.match(covered.source, /#page\(margin: 0pt, numbering: none\)/);
  assert.match(
    covered.source,
    /#image\("\/images\/0.png", width: 100%, height: 100%, fit: "contain"\)/,
  );
  assert.ok(covered.source.indexOf("#image(") < covered.source.indexOf("#outline("));
  assert.doesNotMatch(covered.source, /#v\(30%\)/);
  assert.match(browserBook(files, "demo").source, /#v\(30%\)/);
});
