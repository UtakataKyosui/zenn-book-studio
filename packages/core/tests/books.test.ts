import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parse } from "yaml";
import { openLibrary, renderBookPdf } from "../src/index.ts";
import { typstSource, type PrintBook } from "../src/pdf.ts";

test("本と章を作成し、Zennの章順に登録する。重複時には既存原稿を維持する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-books-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "書名: 引用符も使える");
  assert.throws(() => library.createBook("../bad", "本"), /ID/);
  const id = library.createChapter("demo", "intro", "章: はじめに");
  library.createChapter("demo", "next", "続き");
  assert.deepEqual(parse(library.read("books/demo/config.yaml")).chapters, ["intro", "next"]);
  assert.match(library.read(id), /章: はじめに/);
  assert.throws(() => library.createChapter("demo", "intro", "上書き"), /同じ章/);
  assert.match(library.read(id), /章: はじめに/);
});

test("番号付きの本で章を追加・削除しても章順の設定を保持する", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-books-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  const config = "title: 番号付きの本\nchapters: # 番号で章順を管理\n";
  library.save("books/demo/config.yaml", config, null);
  library.save("books/demo/02.intro.md", "---\ntitle: はじめに\n---\n\n本文", null);
  library.save("books/demo/10.next.md", "---\ntitle: 続き\n---\n\n本文", null);
  library.save("books/demo/draft.md", "# 未登録", null);
  assert.throws(() => library.createChapter("demo", "intro", "重複"), /同じ章/);
  const id = library.createChapter("demo", "_end", "最後の章");
  assert.equal(id, "books/demo/11._end.md");
  assert.equal(
    Buffer.from(await renderBookPdf(library, "demo"))
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  library.deleteChapter("demo", "02.intro", library.read("books/demo/02.intro.md"));
  assert.ok(!library.list().includes("books/demo/02.intro.md"));
  assert.equal(library.read("books/demo/config.yaml"), config);
});

test("新規チャプターのIDと100章の上限を検証する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-books-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  const chapters = Array.from({ length: 99 }, (_, i) => "chapter-" + i);
  library.save("books/demo/config.yaml", `title: 本\nchapters: [${chapters.join(", ")}]\n`, null);
  for (const slug of ["wrong.slug", "A", "a".repeat(51)]) {
    assert.throws(() => library.createChapter("demo", slug, "章"), /1〜50文字/);
  }
  assert.equal(
    library.createChapter("demo", "-".repeat(50), "最後の章"),
    `books/demo/${"-".repeat(50)}.md`,
  );
  assert.throws(() => library.createChapter("demo", "overflow", "章"), /100個まで/);
  assert.ok(!library.list().includes("books/demo/overflow.md"));
});

test("紙の本の設定を検証し、Zenn原稿からA5と奥付を含むPDFを生成する", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-print-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "共通の本");
  const id = library.createChapter("demo", "intro", "はじめに");
  const original = library.read(id);
  library.save(id, original + ":::message\n同じ原稿です。\n:::\n", original);
  library.save(
    "books/demo/print.yaml",
    "size: A5\nauthor: 著者\nedition: 初版\ncolophon: 発行元\n",
    null,
  );
  assert.throws(() => library.save("books/demo/print.yaml", "size: INVALID", null), /B5/);
  assert.throws(() => library.save("books/demo/print.yaml", "author: [invalid]", null), /文字列/);
  assert.throws(() => library.save("books/demo/print.yaml", "fontDir: [invalid]", null), /fontDir/);
  const pdf = Buffer.from(await renderBookPdf(library, "demo"));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(library.read(id), /:::message/);
});

const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("cover.png renders as the PDF cover, while an outside symlink is rejected", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-cover-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "表紙のある本");
  library.createChapter("demo", "intro", "はじめに");
  writeFileSync(join(root, "books/demo/cover.png"), image);
  assert.equal(
    Buffer.from(await renderBookPdf(library, "demo"))
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  const outside = mkdtempSync(join(tmpdir(), "studio-outside-cover-"));
  onTestFinished(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, "cover.png"), image);
  rmSync(join(root, "books/demo/cover.png"));
  symlinkSync(join(outside, "cover.png"), join(root, "books/demo/cover.png"));
  await assert.rejects(renderBookPdf(library, "demo"), /画像が原稿ディレクトリの外/);
});

function richBook() {
  const root = mkdtempSync(join(tmpdir(), "studio-typst-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "組版の確認");
  const id = library.createChapter("demo", "intro", "はじめに");
  mkdirSync(join(root, "books/demo/images"));
  writeFileSync(join(root, "books/demo/images/dot.png"), image);
  library.save(
    id,
    library.read(id) +
      [
        '本文の #panic("evaluated") と $x$ と <b>html</b> は文字として組む。',
        "",
        "- 項目[^1]",
        "",
        "| 左 | 右 |",
        "| -- | -- |",
        "| a | b |",
        "",
        "```ts:a.ts",
        'const x = "#panic()";',
        "```",
        "",
        "![画像](./images/dot.png) ![外部](https://example.com/a.png)",
        "",
        "[^1]: 脚注",
        "",
      ].join("\n"),
    library.read(id),
  );
  library.save("books/demo/print.yaml", "author: 著者\ncolophon: 発行元\n", null);
  return { library, id };
}

test("原稿のTypst記法をコードとして評価せず、表・脚注・画像を含むPDFを組版する", async () => {
  const { library } = richBook();
  const pdf = Buffer.from(await renderBookPdf(library, "demo"));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});

test("原稿ディレクトリの外の画像とフォントは読まない", async () => {
  const { library, id } = richBook();
  const source = library.read(id);
  library.save(
    id,
    source + `\n![](${relative(join(library.root, "books/demo"), "/etc/hosts")})\n`,
    source,
  );
  await assert.rejects(renderBookPdf(library, "demo"), /画像が原稿ディレクトリの外/);
  library.save(id, source + "\n![](./images/missing.png)\n", library.read(id));
  await assert.rejects(renderBookPdf(library, "demo"), /^Error: 画像が見つかりません$/);
  library.save(id, source, library.read(id));
  library.save(
    "books/demo/print.yaml",
    "fontDir: ../../..\n",
    library.read("books/demo/print.yaml"),
  );
  await assert.rejects(
    renderBookPdf(library, "demo"),
    /フォントのディレクトリが原稿ディレクトリの外/,
  );
  library.save("books/demo/print.yaml", "fontDir: fonts\n", library.read("books/demo/print.yaml"));
  await assert.rejects(renderBookPdf(library, "demo"), /フォントのディレクトリが見つかりません/);
});

function book(...chapters: string[]): PrintBook {
  return {
    size: "B5",
    title: "本",
    author: "",
    summary: "",
    edition: "",
    colophon: "",
    chapters: chapters.map((markdown, i) => ({ title: "章" + (i + 1), markdown })),
    image: () => null,
  };
}

test("表の行は見出しの列数にそろえ、足りないセルは空にして余りは捨てる", () => {
  const source = typstSource(
    book("| a | b |\n| - | - |\n| one |\n| two | three | four |\n"),
    () => null,
  );
  assert.match(
    source,
    /#table\(columns: 2, align: \(left, left,\), table\.header\(\[#"a"\], \[#"b"\]\), \[#"one"\], \[\], \[#"two"\], \[#"three"\]\)/,
  );
  assert.doesNotMatch(source, /four/);
});

test("同じ脚注を複数回参照しても1つの脚注にまとめ、章ごとに別の脚注として扱う", () => {
  const source = typstSource(
    book("一[^1]と二[^1]\n\n[^1]: 共通\n", "三[^1]\n\n[^1]: 別の章\n"),
    () => null,
  );
  assert.equal(source.match(/#footnote\[#"共通"\]<fn-1>/g)?.length, 1);
  assert.equal(source.match(/#footnote\(<fn-1>\)/g)?.length, 1);
  assert.match(source, /#footnote\[#"別の章"\]<fn-2>/);
});

test("同じ脚注を複数回参照する本もTypstで組版できる", async () => {
  const { library, id } = richBook();
  const source = library.read(id);
  library.save(id, source + "\n再び[^1]\n", source);
  const pdf = Buffer.from(await renderBookPdf(library, "demo"));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});

test("既存の本と目次にない章を上書きせず、日本語のエラーを返す", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-existing-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("b", "B");
  const config = library.read("books/b/config.yaml");
  writeFileSync(join(root, "books/b/x.md"), "既存原稿");
  for (const create of [
    () => library.createBook("b", "変更"),
    () => library.createChapter("b", "x", "変更"),
  ]) {
    assert.throws(create, { message: "同じ名前のファイルが既にあります" });
  }
  assert.equal(library.read("books/b/x.md"), "既存原稿");
  assert.equal(library.read("books/b/config.yaml"), config);
});

test("章削除は目次とファイルを更新し、古い原稿と不正なパスを拒否する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-delete-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "本");
  const id = library.createChapter("demo", "intro", "はじめに");
  library.createChapter("demo", "next", "次の章");
  const original = library.read(id);
  assert.throws(() => library.deleteChapter("demo", "intro", "古い原稿"), /更新/);
  assert.throws(() => library.deleteChapter("demo", "../intro", original), /ID/);
  assert.equal(library.read(id), original);
  library.deleteChapter("demo", "intro", original);
  assert.ok(!library.list().includes(id));
  assert.deepEqual(parse(library.read("books/demo/config.yaml")).chapters, ["next"]);
});

test("章のIDを変更すると、ファイルと目次の登録が移る", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-books-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.createBook("demo", "本");
  const id = library.createChapter("demo", "intro", "はじめに");
  library.createChapter("demo", "next", "次の章");
  const source = library.read(id);
  assert.throws(() => library.renameChapter("demo", "intro", "next"), /同じ章/);
  assert.throws(() => library.renameChapter("demo", "intro", "Bad.Slug"), /1〜50文字/);
  assert.throws(() => library.renameChapter("demo", "../intro", "start"), /ID/);
  assert.equal(library.renameChapter("demo", "intro", "start"), "books/demo/start.md");
  assert.ok(!library.list().includes(id));
  assert.equal(library.read("books/demo/start.md"), source);
  assert.deepEqual(parse(library.read("books/demo/config.yaml")).chapters, ["start", "next"]);
});

test("目次を持たない本では、章の番号を残してIDを変更する", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-books-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.save("books/demo/config.yaml", "title: 本\n", null);
  library.save("books/demo/1.intro.md", "---\ntitle: A\n---\n", null);
  library.save("books/demo/2.next.md", "---\ntitle: B\n---\n", null);
  assert.throws(() => library.renameChapter("demo", "1.intro", "next"), /同じ章/);
  assert.equal(library.renameChapter("demo", "1.intro", "start"), "books/demo/1.start.md");
  assert.deepEqual(
    library.list().filter((item) => item.endsWith(".md")),
    ["books/demo/1.start.md", "books/demo/2.next.md"],
  );
});

test("a cover.png that is not a PNG falls back to the generated title page", async () => {
  const root = mkdtempSync(join(tmpdir(), "zenn-cover-fake-"));
  mkdirSync(join(root, "books/demo"), { recursive: true });
  writeFileSync(join(root, "books/demo/config.yaml"), "title: Demo\nchapters:\n  - one\n");
  writeFileSync(join(root, "books/demo/one.md"), "---\ntitle: One\n---\n\n本文\n");
  writeFileSync(join(root, "books/demo/cover.png"), "not a png");
  const pdf = await renderBookPdf(openLibrary(root), "demo");
  assert.ok(pdf.length > 0);
});
