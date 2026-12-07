import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, test } from "vite-plus/test";
import { openLibrary, renderBookPdf } from "../src/index.ts";
import { browserBook, designThemes } from "../src/browser.ts";
import { parseDesign, parsePresets } from "../src/config.ts";
import { typstSource, type PrintBook, type PrintDesign } from "../src/typst.ts";

function book(design?: PrintDesign): PrintBook {
  return {
    size: "B5",
    title: "本",
    author: "",
    summary: "",
    edition: "",
    colophon: "",
    design,
    chapters: [{ title: "章", markdown: "本文\n" }],
    image: () => null,
  };
}

const fontList =
  '("Source Han Serif JP", "Noto Serif CJK JP", "Noto Serif JP", "Hiragino Mincho ProN",)';

test("design未指定と空のdesignは従来と同じTypstソースになる", () => {
  const source = typstSource(book(), () => null);
  assert.equal(
    typstSource(book({}), () => null),
    source,
  );
  const expected = [
    '#set document(title: "本")',
    '#set page(width: 182mm, height: 257mm, margin: (x: 18mm, y: 20mm), numbering: "1")',
    `#set text(lang: "ja", font: ${fontList}, size: 9pt)`,
    "#set par(justify: true, leading: 0.9em, first-line-indent: (amount: 1em, all: true))",
    `#show raw: set text(font: ("DejaVu Sans Mono", ..${fontList}))`,
    "#show raw.where(block: true): block.with(width: 100%, fill: luma(245), inset: 8pt, radius: 2pt)",
    "#show heading.where(level: 1): set text(size: 18pt)",
    "#show heading.where(level: 2): set text(size: 13pt)",
    "#show heading.where(level: 3): set text(size: 11pt)",
    "#show heading: set block(above: 1.6em, below: 1em)",
  ];
  assert.equal(source.split("\n\n").slice(0, expected.length).join("\n"), expected.join("\n"));
});

test("designの値がTypstソースに反映される", () => {
  const source = typstSource(
    book({
      theme: "default",
      margin: { x: "20mm", y: "25.5mm" },
      fontSize: "10pt",
      leading: "1em",
      indent: "0em",
      headings: { h1: "20pt", h3: "12pt" },
      accentColor: "#1f4e79",
      pageNumbering: "- 1 -",
      code: { background: "#f5f5f5" },
    }),
    () => null,
  );
  assert.match(source, /margin: \(x: 20mm, y: 25\.5mm\), numbering: "- 1 -"\)/);
  assert.match(source, /size: 10pt\)/);
  assert.match(source, /leading: 1em, first-line-indent: \(amount: 0em, all: true\)/);
  assert.match(
    source,
    /fill: rgb\("#f5f5f5"\), inset: 8pt, radius: 2pt, stroke: 0\.5pt \+ rgb\("#1f4e79"\)\)/,
  );
  assert.match(source, /level: 1\): set text\(size: 20pt, fill: rgb\("#1f4e79"\)\)/);
  assert.match(source, /level: 2\): set text\(size: 13pt, fill: rgb\("#1f4e79"\)\)/);
  assert.match(source, /level: 3\): set text\(size: 12pt, fill: rgb\("#1f4e79"\)\)/);
  assert.match(
    typstSource(book({ pageNumbering: "none" }), () => null),
    /numbering: none\)/,
  );
});

test("不正なdesignの値は拒否してTypstへの注入を防ぐ", () => {
  const invalid: unknown[] = [
    "text",
    [],
    { unknown: 1 },
    { fontSize: "9px" },
    { fontSize: "9pt) #panic()" },
    { margin: { x: "18mm", z: "1mm" } },
    { margin: { y: 18 } },
    { headings: { h4: "10pt" } },
    { leading: "-1em" },
    { accentColor: "red" },
    { accentColor: '#fff") #panic("' },
    { code: { background: "#fff" } },
    { pageNumbering: "i" },
    { theme: "a b" },
  ];
  for (const design of invalid)
    assert.throws(() => parseDesign(design), /print\.yaml/, JSON.stringify(design));
  assert.deepEqual(parseDesign({ fontSize: "9.5pt", pageNumbering: 1 }), {
    fontSize: "9.5pt",
    pageNumbering: "1",
  });
  assert.equal(parseDesign(undefined), undefined);
});

test("ブラウザ組版はdesignを検証して反映する", () => {
  const files = (print: string) => ({
    "books/demo/config.yaml": "title: 本\nchapters: [a]\n",
    "books/demo/a.md": "---\ntitle: 章\n---\n\n本文\n",
    "books/demo/print.yaml": print,
  });
  const result = browserBook(files("design:\n  fontSize: 10pt\n"), "demo");
  assert.match(result.source, /size: 10pt\)/);
  // An unquoted `1` is a YAML number; it must reach Typst as the "1" pattern.
  assert.match(
    browserBook(files("design:\n  pageNumbering: 1\n"), "demo").source,
    /numbering: "1"\)/,
  );
  assert.throws(
    () => browserBook(files('design:\n  fontSize: "9px"\n'), "demo"),
    /design\.fontSize/,
  );
});

test("designThemesはブラウザ用エントリからも参照でき、全プリセットが組版できる", async () => {
  assert.deepEqual(designThemes, [
    "default",
    "compact",
    "readable",
    "technical",
    "elegant",
    "modern",
  ]);
  const { renderTypst } = await import("../src/pdf.ts");
  // Show rules only run when their element exists, so the chapter uses every decorated element.
  const markdown =
    "本文と[リンク](https://example.com)と`code`と脚注[^1]。\n\n# 節\n\n## 節2\n\n### 小見出し\n\n> 引用\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n| a | b |\n| - | -: |\n| 1 | 2 |\n| 3 | 4 |\n\n- 項目\n\n[^1]: 注\n";
  for (const theme of designThemes) {
    const rich = {
      ...book({ theme }),
      author: "著者",
      summary: "概要",
      chapters: [
        { title: "章", markdown },
        { title: "次", markdown: "次の本文\n" },
      ],
    };
    assert.match(
      typstSource(rich, () => null),
      /^#set document/,
    );
    const pdf = await renderTypst(rich);
    assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-", theme);
  }
  // Every style without an accent colour exercises the luma fallbacks.
  for (const [chapterStyle, sectionStyle, quoteStyle, tableStyle, titlePage] of [
    ["label", "underline", "bar", "rules", "framed"],
    ["band", "bar", "box", "striped", "band"],
    ["centered", "band", "plain", "grid", "simple"],
  ] as const) {
    const design: PrintDesign = {
      chapterStyle,
      sectionStyle,
      quoteStyle,
      tableStyle,
      titlePage,
      runningHead: true,
      pageNumbering: "1 / 1",
      paragraphSpacing: "1.3em",
      linkColor: "#0000ff",
      code: { fontSize: "8pt", lineNumbers: true, inlineBackground: "#eeeeee" },
    };
    const pdf = await renderTypst({
      ...book(design),
      author: "著者",
      chapters: [
        { title: "章", markdown },
        { title: "次", markdown: "次の本文\n" },
      ],
    });
    assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-", chapterStyle);
  }
});

test("プリセットの値を個別指定が上書きし、defaultは従来と同じになる", () => {
  const source = (design: PrintDesign) => typstSource(book(design), () => null);
  assert.equal(source({ theme: "default" }), source({}));
  assert.match(source({ theme: "compact" }), /margin: \(x: 14mm, y: 16mm\)/);
  assert.match(source({ theme: "compact" }), /size: 8\.5pt\)/);
  assert.match(source({ theme: "compact" }), /leading: 0\.8em/);
  assert.match(source({ theme: "readable" }), /size: 10pt\)/);
  assert.match(source({ theme: "readable" }), /leading: 1em/);
  const overridden = source({ theme: "compact", fontSize: "9pt", margin: { x: "10mm" } });
  assert.match(overridden, /margin: \(x: 10mm, y: 16mm\)/);
  assert.match(overridden, /size: 9pt\)/);
  assert.match(overridden, /leading: 0\.8em/);
  const technical = source({ theme: "technical", accentColor: "#aa0000" });
  assert.match(technical, /stroke: \(left: 2pt \+ rgb\("#aa0000"\)\)/);
  assert.match(
    technical,
    /outlined: true\): it => block\(.*\n.*\n  block\(width: 100%, fill: rgb\("#aa0000"\)/,
  );
  assert.match(
    technical,
    /level: 2\)\.or\(heading\.where\(level: 3\)\): it => block\(.*stroke: \(left: 3pt/,
  );
  assert.match(technical, /#set page\(header: context/);
  assert.match(technical, /show raw\.line/);
  assert.match(technical, /calc\.even\(y\)/);
  assert.doesNotMatch(
    source({ theme: "technical", runningHead: false, code: { lineNumbers: false } }),
    /header: context|raw\.line/,
  );
  // headingUnderline only applies to levels whose style is plain.
  const underlined = source({ headingUnderline: true, chapterStyle: "label" });
  assert.doesNotMatch(underlined, /level: 1\): it => stack/);
  assert.match(underlined, /level: 2\): it => stack/);
  assert.doesNotMatch(source({}), /stack\(|left: 2pt/);
});

test("未知のテーマ名と不正な装飾指定は日本語のエラーで拒否する", () => {
  // A name that could be a user preset passes the isolated check; typesetting reports it as missing.
  assert.deepEqual(parseDesign({ theme: "fancy" }), { theme: "fancy" });
  assert.throws(
    () => typstSource(book({ theme: "fancy" }), () => null),
    /design\.theme「fancy」は組み込みのプリセットにも \.zenn-studio\/print-presets\.yaml にもありません/,
  );
  assert.throws(() => parseDesign({ theme: "Fancy" }), /print\.yaml の design\.theme .*technical/);
  assert.throws(() => parseDesign({ theme: "toString" }), /design\.theme/);
  assert.throws(() => parseDesign({ headingUnderline: "yes" }), /headingUnderline/);
  assert.throws(() => parseDesign({ code: { leftBorder: 1 } }), /leftBorder/);
  assert.throws(
    () => parseDesign({ chapterStyle: "fancy" }),
    /design\.chapterStyle は "plain"・"label"/,
  );
  assert.throws(() => parseDesign({ sectionStyle: "x" }), /sectionStyle/);
  assert.throws(() => parseDesign({ quoteStyle: "x" }), /quoteStyle/);
  assert.throws(() => parseDesign({ tableStyle: "x" }), /tableStyle/);
  assert.throws(() => parseDesign({ titlePage: "x" }), /titlePage/);
  assert.throws(() => parseDesign({ runningHead: "yes" }), /runningHead/);
  assert.throws(() => parseDesign({ linkColor: "blue" }), /linkColor/);
  assert.throws(() => parseDesign({ paragraphSpacing: "1" }), /paragraphSpacing/);
  assert.throws(() => parseDesign({ code: { fontSize: "8px" } }), /code\.fontSize/);
  assert.throws(() => parseDesign({ code: { lineNumbers: "on" } }), /lineNumbers/);
  assert.throws(() => parseDesign({ code: { inlineBackground: "#fff" } }), /inlineBackground/);
  const full = {
    paragraphSpacing: "1.3em",
    linkColor: "#0000ff",
    chapterStyle: "centered",
    sectionStyle: "band",
    quoteStyle: "box",
    tableStyle: "rules",
    titlePage: "framed",
    runningHead: true,
    pageNumbering: "1 / 1",
    code: { fontSize: "8pt", lineNumbers: true, inlineBackground: "#eeeeee" },
  };
  assert.deepEqual(parseDesign(structuredClone(full)), full);
  const fullSource = typstSource(book(full as PrintDesign), () => null);
  assert.match(fullSource, /#set par\(spacing: 1\.3em\)/);
  assert.match(fullSource, /numbering: "1 \/ 1"\)/);
  assert.match(fullSource, /text\(fill: rgb\("#0000ff"\), it\)/);
  assert.match(fullSource, /set text\(size: 8pt\)/);
  assert.match(fullSource, /box\.with\(fill: rgb\("#eeeeee"\)/);
  assert.deepEqual(parseDesign({ theme: "technical", code: { leftBorder: false } }), {
    theme: "technical",
    code: { leftBorder: false },
  });
  assert.throws(
    () =>
      browserBook(
        {
          "books/demo/config.yaml": "title: 本\nchapters: [a]\n",
          "books/demo/a.md": "---\ntitle: 章\n---\n\n本文\n",
          "books/demo/print.yaml": "design:\n  theme: fancy\n",
        },
        "demo",
      ),
    /design\.theme/,
  );
});

test("previewは最初の章の冒頭だけを組み、表紙・目次・奥付を含めない", () => {
  const long = Array.from({ length: 400 }, (_, i) => `段落${i}の本文です。`).join("\n\n");
  const preview = {
    ...book({ fontSize: "10pt" }),
    author: "著者",
    colophon: "発行元",
    chapters: [
      { title: "最初", markdown: long },
      { title: "次の章", markdown: "二章目\n" },
    ],
    preview: true,
  };
  const source = typstSource(preview, () => null);
  assert.match(source, /size: 10pt\)/);
  assert.match(source, /最初/);
  assert.doesNotMatch(source, /outline|奥付|発行元|次の章|pagebreak/);
  assert.match(source, /段落0の本文です/);
  assert.doesNotMatch(source, /段落399の本文です/);
  assert.match(
    typstSource({ ...preview, preview: false }, () => null),
    /outline/,
  );
});

test("renderBookPdfは未保存のprint.yamlでプレビューを組版し、不正な設定を拒否する", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-design-preview-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.save("books/demo/config.yaml", "title: 本\nchapters:\n  - a\n", null);
  library.save("books/demo/a.md", "---\ntitle: 章\n---\n\n本文\n", null);
  const pdf = await renderBookPdf(library, "demo", {
    preview: true,
    printSource: "design:\n  theme: compact\n",
  });
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-");
  await assert.rejects(
    renderBookPdf(library, "demo", { preview: true, printSource: "design:\n  fontSize: 9px\n" }),
    /design\.fontSize/,
  );
});

const presetsSource = `# 自分のプリセット
presets:
  my-tech:
    label: 自分用の技術書
    design:
      theme: technical
      accentColor: "#8a2be2"
      code: { lineNumbers: false }
  plain-note:
    design:
      fontSize: 10pt
`;

test("作成したプリセットを読み、組み込み→作成したプリセット→個別指定の順に重ねる", async () => {
  const presets = parsePresets(presetsSource);
  assert.deepEqual([...presets.keys()], ["my-tech", "plain-note"]);
  assert.equal(presets.get("my-tech")?.label, "自分用の技術書");
  assert.equal(presets.get("plain-note")?.label, "plain-note");
  const source = (design: PrintDesign) => typstSource({ ...book(design), presets }, () => null);
  const mine = source({ theme: "my-tech" });
  // From technical, the base built-in.
  assert.match(mine, /CHAPTER/);
  assert.match(mine, /calc\.even\(y\)/);
  // From the user preset.
  assert.match(mine, /rgb\("#8a2be2"\)/);
  assert.doesNotMatch(mine, /raw\.line/);
  assert.match(mine, /stroke: \(left: 2pt \+ rgb\("#8a2be2"\)\)/);
  // Explicit keys win over the user preset.
  assert.match(source({ theme: "my-tech", accentColor: "#112233" }), /rgb\("#112233"\)/);
  assert.doesNotMatch(source({ theme: "my-tech", accentColor: "#112233" }), /8a2be2/);
  assert.match(source({ theme: "plain-note" }), /size: 10pt\)/);
  assert.equal(parsePresets("").size, 0);
  assert.equal(parsePresets("presets: {}\n").size, 0);
  const { renderTypst } = await import("../src/pdf.ts");
  const pdf = await renderTypst({ ...book({ theme: "my-tech" }), presets });
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-");
});

test("不正なプリセットファイルは日本語のエラーで拒否する", () => {
  const invalid: [string, RegExp][] = [
    ["- a\n", /YAMLオブジェクト/],
    ["other: 1\n", /other は指定できません/],
    ["presets: [a]\n", /presets はオブジェクト/],
    ["presets:\n  Bad:\n    design: {}\n", /プリセット名「Bad」/],
    ["presets:\n  technical:\n    design: {}\n", /組み込みのプリセットと同じ名前/],
    [
      "presets:\n  a:\n    design:\n      theme: b\n",
      /プリセット「a」: プリセットの theme は組み込み/,
    ],
    ["presets:\n  a:\n    design:\n      fontSize: 9px\n", /プリセット「a」: design\.fontSize/],
    ["presets:\n  a:\n    style: {}\n", /style は指定できません/],
    ["presets:\n  a:\n    label: 1\n", /label/],
    ["presets:\n  a: 1\n", /オブジェクト/],
  ];
  for (const [source, message] of invalid)
    assert.throws(() => parsePresets(source), message, source);
  assert.throws(
    () =>
      parsePresets("presets:\n" + Array.from({ length: 51 }, (_, i) => `  p${i}: {}\n`).join("")),
    /50 個まで/,
  );
});

test("ライブラリとブラウザ組版は .zenn-studio/print-presets.yaml を読む", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-presets-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  library.save("books/demo/config.yaml", "title: 本\nchapters:\n  - a\n", null);
  library.save("books/demo/a.md", "---\ntitle: 章\n---\n\n本文\n", null);
  await assert.rejects(
    renderBookPdf(library, "demo", { preview: true, printSource: "design:\n  theme: my-tech\n" }),
    /my-tech/,
  );
  assert.throws(
    () => library.save(".zenn-studio/print-presets.yaml", "presets: [a]\n", null),
    /presets/,
  );
  library.save(".zenn-studio/print-presets.yaml", presetsSource, null);
  assert.equal(library.read(".zenn-studio/print-presets.yaml"), presetsSource);
  // The presets file is not a manuscript, so it is not listed.
  assert.ok(!library.list().includes(".zenn-studio/print-presets.yaml"));
  const pdf = await renderBookPdf(library, "demo", {
    preview: true,
    printSource: "design:\n  theme: my-tech\n",
  });
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-");
  writeFileSync(join(root, ".zenn-studio/print-presets.yaml"), "presets: [a]\n");
  const builtin = await renderBookPdf(library, "demo", {
    preview: true,
    printSource: "design:\n  theme: technical\n",
  });
  assert.equal(Buffer.from(builtin).subarray(0, 5).toString(), "%PDF-");
  await assert.rejects(
    renderBookPdf(library, "demo", { preview: true, printSource: "design:\n  theme: my-tech\n" }),
    /presets はオブジェクト/,
  );
  const files = {
    "books/demo/config.yaml": "title: 本\nchapters: [a]\n",
    "books/demo/a.md": "---\ntitle: 章\n---\n\n本文\n",
    "books/demo/print.yaml": "design:\n  theme: my-tech\n",
  };
  assert.throws(() => browserBook(files, "demo"), /my-tech/);
  assert.match(
    browserBook({ ...files, ".zenn-studio/print-presets.yaml": presetsSource }, "demo").source,
    /rgb\("#8a2be2"\)/,
  );
  // A broken presets file only affects books that name a created preset.
  const broken = { ...files, ".zenn-studio/print-presets.yaml": "presets: [a]\n" };
  assert.throws(() => browserBook(broken, "demo"), /presets はオブジェクト/);
  assert.match(
    browserBook({ ...broken, "books/demo/print.yaml": "design:\n  theme: technical\n" }, "demo")
      .source,
    /CHAPTER/,
  );
});
