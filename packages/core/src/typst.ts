import type { PhrasingContent, Root, RootContent } from "mdast";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfm } from "micromark-extension-gfm";
import { resolveDesign } from "./design.ts";

/** Typesetting options from print.yaml's `design`. Every field is optional and defaults to the built-in look. */
export interface PrintDesign {
  /** Preset name (see `designThemes`). The explicit fields below override the preset's values. */
  theme?: string;
  margin?: { x?: string; y?: string };
  fontSize?: string;
  leading?: string;
  indent?: string;
  headings?: { h1?: string; h2?: string; h3?: string };
  /** `#rrggbb`. Colours headings and outlines code blocks. Unset leaves both unchanged. */
  accentColor?: string;
  /** Draws a rule under h1 and h2, in the accent colour when set. */
  headingUnderline?: boolean;
  pageNumbering?: "1" | "- 1 -" | "none";
  /** `leftBorder` replaces the code block outline with a left border in the accent colour. */
  code?: { background?: string; leftBorder?: boolean };
}

export interface PrintBook {
  size: "B5" | "A5";
  title: string;
  author: string;
  summary: string;
  edition: string;
  colophon: string;
  /** Book-relative cover image, replacing the generated title page when present. */
  cover?: string;
  /** Absolute directory of extra fonts, already checked to be inside the library. */
  fontDir?: string;
  design?: PrintDesign;
  /** Typeset only the start of the first chapter (no cover, contents or colophon) to check the design quickly. */
  preview?: boolean;
  chapters: { title: string; markdown: string }[];
  /** Absolute path of a local image, or null for an external URL. Throws outside the library. */
  image(src: string): string | null;
}

/** Page sizes in millimetres (JIS B5 and A5). */
const pageSizes = { B5: [182, 257], A5: [148, 210] } as const;

const fonts = ["Source Han Serif JP", "Noto Serif CJK JP", "Noto Serif JP", "Hiragino Mincho ProN"];

/** The Typst document for a book. `image` maps an image reference to a path in the Typst project. */
export function typstSource(book: PrintBook, image: (src: string) => string | null): string {
  const writer = new TypstWriter(image);
  const [width, height] = pageSizes[book.size];
  const fontList = "(" + fonts.map(string).join(", ") + ",)";
  const design = resolveDesign(book.design);
  const color = (value: string) => `rgb(${string(value)})`;
  const accent = design.accentColor ? color(design.accentColor) : null;
  const heading = (size: string) => `size: ${size}${accent ? ", fill: " + accent : ""}`;
  const numbering = design.pageNumbering === "none" ? "none" : string(design.pageNumbering ?? "1");
  const cover = book.cover && !book.preview ? image(book.cover) : null;
  const lines = [
    `#set document(title: ${string(book.title)}${book.author ? ", author: " + string(book.author) : ""})`,
    `#set page(width: ${width}mm, height: ${height}mm, margin: (x: ${design.margin?.x ?? "18mm"}, y: ${design.margin?.y ?? "20mm"}), numbering: ${numbering})`,
    `#set text(lang: "ja", font: ${fontList}, size: ${design.fontSize ?? "9pt"})`,
    `#set par(justify: true, leading: ${design.leading ?? "0.9em"}, first-line-indent: (amount: ${design.indent ?? "1em"}, all: true))`,
    `#show raw: set text(font: ("DejaVu Sans Mono", ..${fontList}))`,
    `#show raw.where(block: true): block.with(width: 100%, fill: ${design.code?.background ? color(design.code.background) : "luma(245)"}, inset: 8pt, radius: 2pt${design.code?.leftBorder ? ", stroke: (left: 2pt + " + (accent ?? "luma(120)") + ")" : accent ? ", stroke: 0.5pt + " + accent : ""})`,
    `#show heading.where(level: 1): set text(${heading(design.headings?.h1 ?? "18pt")})`,
    `#show heading.where(level: 2): set text(${heading(design.headings?.h2 ?? "13pt")})`,
    `#show heading.where(level: 3): set text(${heading(design.headings?.h3 ?? "11pt")})`,
    `#show heading: set block(above: 1.6em, below: 1em)`,
    ...(design.headingUnderline
      ? [1, 2].map(
          (level) =>
            `#show heading.where(level: ${level}): it => stack(spacing: 0.5em, it, line(length: 100%, stroke: 0.5pt + ${accent ?? "luma(120)"}))`,
        )
      : []),
    `#set image(fit: "contain")`,
    `#context if measure(text(font: ${fontList}, fallback: false, "あ")).width == 0pt { panic("日本語フォントが見つかりません。Source Han Serif JPなどをインストールするか、print.yamlのfontDirにフォントのディレクトリを指定してください") }`,
    ...(book.preview
      ? []
      : [
          cover
            ? `#page(margin: 0pt, numbering: none)[#set par(first-line-indent: 0pt)\n#image(${string(cover)}, width: 100%, height: 100%, fit: "contain")]`
            : `#page(numbering: none)[#v(30%)#align(center)[#text(size: 24pt, ${string(book.title)})#v(1em)#text(size: 12pt, ${string(book.author)})]#v(2em)${text(book.summary)}]`,
          `#outline(title: "目次", depth: 1)`,
        ]),
  ];
  for (const chapter of book.preview ? book.chapters.slice(0, 1) : book.chapters) {
    lines.push(
      ...(book.preview ? [] : ["#pagebreak()"]),
      `#heading(level: 1)[${text(chapter.title)}]`,
      writer.chapter(
        parseChapter(book.preview ? previewMarkdown(chapter.markdown) : chapter.markdown).children,
      ),
    );
  }
  if (!book.preview && (book.author || book.edition || book.colophon)) {
    lines.push(
      "#pagebreak()",
      `#text(size: 18pt, "奥付")`,
      ...[book.title, book.author, book.edition, ...book.colophon.split("\n")].map(
        (line) => text(line) || "#v(0.5em)",
      ),
    );
  }
  return lines.join("\n\n");
}

const previewLength = 2500;

/** The start of a chapter, cut at a blank line outside code fences so the cut never splits a block. */
export function previewMarkdown(markdown: string): string {
  if (markdown.length <= previewLength) return markdown;
  let fenced = false;
  let end = 0;
  let offset = 0;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && !line.trim() && offset > 0) {
      if (offset > previewLength) break;
      end = offset;
    }
    offset += line.length + 1;
  }
  return markdown.slice(0, end || previewLength);
}

/** A Typst string literal. */
function string(value: string) {
  return (
    '"' +
    value.replace(
      /[\\"\n\r\t]/g,
      (c) => ({ "\n": "\\n", "\r": "\\r", "\t": "\\t" })[c] ?? "\\" + c,
    ) +
    '"'
  );
}

/** Manuscript text as markup. */
function text(value: string) {
  return value ? "#" + string(joinLines(value)) : "";
}

class TypstWriter {
  private footnotes = new Map<string, RootContent[]>();
  private labels = new Map<string, string>();
  private count = 0;
  private image: (src: string) => string | null;

  constructor(image: (src: string) => string | null) {
    this.image = image;
  }

  /** Footnote identifiers are per chapter, so each chapter starts with no notes. */
  chapter(nodes: RootContent[]): string {
    this.footnotes.clear();
    this.labels.clear();
    return this.blocks(nodes);
  }

  private blocks(nodes: RootContent[]): string {
    for (const node of nodes)
      if (node.type === "footnoteDefinition") this.footnotes.set(node.identifier, node.children);
    return nodes
      .map((node) => this.block(node))
      .filter(Boolean)
      .join("\n\n");
  }

  private block(node: RootContent): string {
    switch (node.type) {
      case "paragraph":
        return this.inline(node.children);
      case "heading":
        return `#heading(level: ${Math.min(node.depth + 1, 6)})[${this.inline(node.children)}]`;
      case "code":
        return `#raw(block: true, ${node.lang ? "lang: " + string(node.lang) + ", " : ""}${string(node.value)})`;
      case "blockquote":
        return `#quote(block: true)[${this.blocks(node.children)}]`;
      case "list": {
        const items = node.children.map((item) => {
          const mark = item.checked === true ? "☑ " : item.checked === false ? "☐ " : "";
          return `[${mark ? text(mark) : ""}${this.blocks(item.children)}]`;
        });
        const tight = node.spread ? "false" : "true";
        return node.ordered
          ? `#enum(tight: ${tight}, start: ${node.start ?? 1}, ${items.join(", ")})`
          : `#list(tight: ${tight}, ${items.join(", ")})`;
      }
      case "table": {
        const columns = node.children[0]?.children.length ?? 1;
        const align = (node.align ?? []).map((a) =>
          a === "center" ? "center" : a === "right" ? "right" : "left",
        );
        const row = (cells: (typeof node.children)[number]["children"]) =>
          Array.from(
            { length: columns },
            (_, i) => `[${this.inline(cells[i]?.children ?? [])}]`,
          ).join(", ");
        const [head, ...rows] = node.children;
        return `#table(columns: ${columns}${align.length ? ", align: (" + align.join(", ") + ",)" : ""}, ${head ? "table.header(" + row(head.children) + "), " : ""}${rows.map((r) => row(r.children)).join(", ")})`;
      }
      case "thematicBreak":
        return "#line(length: 100%, stroke: 0.5pt)";
      default:
        return "";
    }
  }

  private inline(nodes: PhrasingContent[]): string {
    return nodes.map((node) => this.phrase(node)).join("");
  }

  private phrase(node: PhrasingContent): string {
    switch (node.type) {
      case "text":
        return text(node.value);
      case "emphasis":
        return `#emph[${this.inline(node.children)}]`;
      case "strong":
        return `#strong[${this.inline(node.children)}]`;
      case "delete":
        return `#strike[${this.inline(node.children)}]`;
      case "inlineCode":
        return `#raw(${string(node.value)})`;
      case "break":
        return "#linebreak()";
      case "link":
        return isSafeLink(node.url)
          ? `#link(${string(node.url)})[${this.inline(node.children)}]`
          : this.inline(node.children);
      case "image": {
        const path = this.image(node.url);
        if (!path) return text(node.alt || node.url);
        return `#image(${string(path)}${node.alt ? ", alt: " + string(node.alt) : ""})`;
      }
      case "footnoteReference": {
        const children = this.footnotes.get(node.identifier);
        if (!children) return "";
        const label = this.labels.get(node.identifier);
        if (label) return `#footnote(<${label}>)`;
        const created = "fn-" + ++this.count;
        this.labels.set(node.identifier, created);
        return `#footnote[${this.blocks(children)}]<${created}>`;
      }
      default:
        return "";
    }
  }
}

/**
 * Parses a printed chapter into mdast. Raw HTML is dropped and reference-style links and
 * images are resolved, so later steps only see `link` and `image` nodes.
 */
function parseChapter(markdown: string): Root {
  const root = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const definitions = new Map<string, { url: string; title?: string | null }>();
  visit(root, (node) => {
    if (node.type === "definition") definitions.set(node.identifier, node);
  });
  visit(root, (node, parent, index) => {
    if (node.type === "html" || node.type === "definition") {
      parent.children.splice(index, 1);
      return index;
    }
    if (node.type === "imageReference") {
      const definition = definitions.get(node.identifier);
      parent.children[index] = definition
        ? { type: "image", url: definition.url, alt: node.alt, title: definition.title }
        : { type: "text", value: node.alt || "" };
    }
    if (node.type === "linkReference") {
      const definition = definitions.get(node.identifier);
      parent.children[index] = definition
        ? { type: "link", url: definition.url, title: definition.title, children: node.children }
        : { type: "emphasis", children: node.children };
    }
    return undefined;
  });
  return root;
}

type Node = Root | Root["children"][number];
type Parent = Extract<Node, { children: unknown[] }>;

/** Depth-first walk. The callback may replace the node or return the index to continue from after removing it. */
function visit(
  parent: Parent,
  callback: (node: any, parent: { children: any[] }, index: number) => number | undefined,
) {
  for (let index = 0; index < parent.children.length; index++) {
    const next = callback(parent.children[index], parent, index);
    if (next !== undefined) {
      index = next - 1;
      continue;
    }
    const node = parent.children[index];
    if ("children" in node) visit(node, callback);
  }
}

function isSafeLink(url: string) {
  return /^(?:https?:|mailto:|#)/i.test(url);
}

/** Joins soft line breaks. Next to Japanese characters the break disappears instead of becoming a space. */
function joinLines(value: string) {
  return value.replace(/[ \t]*\r?\n[ \t]*/g, (match: string, offset: number, all: string) =>
    cjk(all[offset - 1]) || cjk(all[offset + match.length]) ? "" : " ",
  );
}

function cjk(char: string | undefined) {
  return (
    !!char && /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\u3000-\u303f\uff00-\uffef]/u.test(char)
  );
}
