import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { browserBook } from "../src/browser.ts";
import { parseDesign } from "../src/config.ts";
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
  assert.throws(
    () => browserBook(files('design:\n  fontSize: "9px"\n'), "demo"),
    /design\.fontSize/,
  );
});
