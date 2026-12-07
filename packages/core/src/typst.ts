import type { PhrasingContent, Root, RootContent } from "mdast";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfm } from "micromark-extension-gfm";
import { designDefaults, resolveDesign, type UserPresets } from "./design.ts";

/** Typesetting options from print.yaml's `design`. Every field is optional and defaults to the built-in look. */
export interface PrintDesign {
  /** Preset name (see `designThemes`). The explicit fields below override the preset's values. */
  theme?: string;
  margin?: { x?: string; y?: string };
  fontSize?: string;
  leading?: string;
  indent?: string;
  /** Space between paragraphs. */
  paragraphSpacing?: string;
  headings?: { h1?: string; h2?: string; h3?: string };
  /** `#rrggbb`. Colours headings and decorations and outlines code blocks. Unset leaves headings black. */
  accentColor?: string;
  /** `#rrggbb`. Colours external links. */
  linkColor?: string;
  /** Draws a rule under h1 and h2, in the accent colour when set. `chapterStyle` / `sectionStyle` take precedence. */
  headingUnderline?: boolean;
  /** Chapter opening: the title only, a "第N章" label with a rule, a filled band, or centred with ornaments. */
  chapterStyle?: "plain" | "label" | "band" | "centered";
  /** Decoration of section headings (`#` and `##` in a chapter). */
  sectionStyle?: "plain" | "underline" | "bar" | "band";
  quoteStyle?: "plain" | "bar" | "box";
  /** `rules` draws only horizontal rules; `striped` fills the header row and alternate rows. */
  tableStyle?: "grid" | "rules" | "striped";
  /** Design of the generated title page. Ignored when `cover` is set. */
  titlePage?: "simple" | "framed" | "band";
  /** Shows the book and chapter titles at the top of each page except chapter openings. */
  runningHead?: boolean;
  pageNumbering?: "1" | "- 1 -" | "1 / 1" | "none";
  /** `leftBorder` replaces the code block outline with a left border in the accent colour. */
  code?: {
    background?: string;
    leftBorder?: boolean;
    fontSize?: string;
    lineNumbers?: boolean;
    /** `#rrggbb`. Background of inline code. */
    inlineBackground?: string;
  };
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
  /** The writer's presets from `.zenn-studio/print-presets.yaml`, which `design.theme` may name. */
  presets?: UserPresets;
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
  const design = resolveDesign(book.design, book.presets);
  const color = (value: string) => `rgb(${string(value)})`;
  const accent = design.accentColor ? color(design.accentColor) : null;
  const heading = (size: string) => `size: ${size}${accent ? ", fill: " + accent : ""}`;
  const numbering = design.pageNumbering === "none" ? "none" : string(design.pageNumbering ?? "1");
  const cover = book.cover && !book.preview ? image(book.cover) : null;
  const sizes = { ...designDefaults.headings, ...design.headings };
  const chapterStyle = design.chapterStyle ?? "plain";
  const sectionStyle = design.sectionStyle ?? "plain";
  const underline = (level: number) =>
    `#show heading.where(level: ${level}): it => stack(spacing: 0.5em, it, line(length: 100%, stroke: 0.5pt + ${accent ?? "luma(120)"}))`;
  const lines = [
    `#set document(title: ${string(book.title)}${book.author ? ", author: " + string(book.author) : ""})`,
    `#set page(width: ${width}mm, height: ${height}mm, margin: (x: ${design.margin?.x ?? designDefaults.margin.x}, y: ${design.margin?.y ?? designDefaults.margin.y}), numbering: ${numbering})`,
    `#set text(lang: "ja", font: ${fontList}, size: ${design.fontSize ?? designDefaults.fontSize})`,
    `#set par(justify: true, leading: ${design.leading ?? designDefaults.leading}, first-line-indent: (amount: ${design.indent ?? designDefaults.indent}, all: true))`,
    `#show raw: set text(font: ("DejaVu Sans Mono", ..${fontList}))`,
    `#show raw.where(block: true): block.with(width: 100%, fill: ${design.code?.background ? color(design.code.background) : "luma(245)"}, inset: 8pt, radius: 2pt${design.code?.leftBorder ? ", stroke: (left: 2pt + " + (accent ?? "luma(120)") + ")" : accent ? ", stroke: 0.5pt + " + accent : ""})`,
    `#show heading.where(level: 1): set text(${heading(sizes.h1)})`,
    `#show heading.where(level: 2): set text(${heading(sizes.h2)})`,
    `#show heading.where(level: 3): set text(${heading(sizes.h3)})`,
    `#show heading: set block(above: 1.6em, below: 1em)`,
    ...(design.headingUnderline
      ? [
          ...(chapterStyle === "plain" ? [underline(1)] : []),
          ...(sectionStyle === "plain" ? [underline(2)] : []),
        ]
      : []),
    ...decorations(design, accent, sizes.h1, book.title),
    `#set image(fit: "contain")`,
    `#context if measure(text(font: ${fontList}, fallback: false, "あ")).width == 0pt { panic("日本語フォントが見つかりません。Source Han Serif JPなどをインストールするか、print.yamlのfontDirにフォントのディレクトリを指定してください") }`,
    ...(book.preview
      ? []
      : [
          cover
            ? `#page(margin: 0pt, numbering: none)[#set par(first-line-indent: 0pt)\n#image(${string(cover)}, width: 100%, height: 100%, fit: "contain")]`
            : titlePage(design.titlePage ?? "simple", accent, book),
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

/** Number of the current chapter, counted from the outlined level-1 headings (the outline's own title is not outlined). */
const chapterNumber = "query(heading.where(level: 1, outlined: true).before(here())).len()";

/** Show and set rules for the optional decorations. Each emits nothing at its built-in value. */
function decorations(
  design: PrintDesign,
  accent: string | null,
  h1: string,
  title: string,
): string[] {
  const ink = accent ?? "luma(60)";
  const rule = accent ?? "luma(120)";
  const tint = (amount: number) =>
    accent ? `${accent}.lighten(${amount}%)` : `luma(${amount < 90 ? 235 : 246})`;
  const chapter = `#show heading.where(level: 1, outlined: true): it => block(width: 100%, above: 0pt, below: 2em, {
  set par(first-line-indent: 0pt, justify: false)`;
  const lines: string[] = [];
  if (design.paragraphSpacing) lines.push(`#set par(spacing: ${design.paragraphSpacing})`);
  switch (design.chapterStyle) {
    case "label":
      lines.push(`${chapter}
  context text(size: ${h1} * 0.5, weight: "bold", tracking: 0.15em, fill: ${ink})[第#${chapterNumber}章]
  v(0.5em, weak: true)
  text(size: ${h1}, weight: "bold", fill: ${accent ?? "black"}, it.body)
  v(0.6em, weak: true)
  line(length: 100%, stroke: 1.2pt + ${ink})
})`);
      break;
    case "band":
      lines.push(`${chapter}
  block(width: 100%, fill: ${ink}, inset: (x: 14pt, y: 16pt), radius: 3pt, {
    set text(fill: white)
    context text(size: ${h1} * 0.45, weight: "bold", tracking: 0.25em)[CHAPTER #${chapterNumber}]
    v(0.5em, weak: true)
    text(size: ${h1}, weight: "bold", it.body)
  })
})`);
      break;
    case "centered":
      lines.push(`${chapter}
  v(3em)
  align(center, {
    context text(size: ${h1} * 0.55, tracking: 0.4em, fill: ${ink})[第 #${chapterNumber} 章]
    v(0.8em, weak: true)
    text(size: ${h1}, weight: "bold", fill: ${accent ?? "black"}, it.body)
    v(0.9em, weak: true)
    stack(dir: ltr, spacing: 6pt, line(length: 3em, stroke: 0.6pt + ${rule}), text(size: ${h1} * 0.4, fill: ${rule}, "◆"), line(length: 3em, stroke: 0.6pt + ${rule}))
  })
  v(1em)
})`);
      break;
  }
  switch (design.sectionStyle) {
    case "underline":
      lines.push(
        `#show heading.where(level: 2).or(heading.where(level: 3)): it => block(width: 100%, inset: (bottom: 0.35em), stroke: (bottom: 0.8pt + ${rule}), it)`,
      );
      break;
    case "bar":
      lines.push(
        `#show heading.where(level: 2).or(heading.where(level: 3)): it => block(width: 100%, inset: (left: 0.6em, y: 0.15em), stroke: (left: 3pt + ${ink}), it)`,
      );
      break;
    case "band":
      lines.push(
        `#show heading.where(level: 2).or(heading.where(level: 3)): it => block(width: 100%, inset: (x: 0.6em, y: 0.45em), fill: ${tint(88)}, stroke: (left: 3pt + ${ink}), radius: (right: 2pt), it)`,
      );
      break;
  }
  switch (design.quoteStyle) {
    case "bar":
      lines.push(
        `#show quote.where(block: true): it => block(width: 100%, inset: (left: 1em, y: 0.3em), stroke: (left: 2pt + ${tint(60)}), text(fill: luma(70), it.body))`,
      );
      break;
    case "box":
      lines.push(
        `#show quote.where(block: true): it => block(width: 100%, inset: 10pt, radius: 3pt, fill: ${tint(92)}, stroke: (left: 3pt + ${ink}), it.body)`,
      );
      break;
  }
  switch (design.tableStyle) {
    case "rules":
      lines.push(
        `#set table(stroke: (_, y) => if y == 0 { (bottom: 0.6pt + ${rule}) }, inset: (x: 6pt, y: 5pt))`,
        `#show table: block.with(stroke: (y: 1pt + ${ink}))`,
        `#show table.cell.where(y: 0): strong`,
      );
      break;
    case "striped":
      lines.push(
        `#set table(stroke: 0.4pt + luma(210), inset: (x: 6pt, y: 5pt), fill: (_, y) => if y == 0 { ${ink} } else if calc.even(y) { ${tint(93)} })`,
        `#show table.cell.where(y: 0): set text(fill: white, weight: "bold")`,
      );
      break;
  }
  if (design.linkColor)
    lines.push(
      `#show link: it => if type(it.dest) == str { text(fill: rgb(${string(design.linkColor)}), it) } else { it }`,
    );
  if (design.code?.fontSize)
    lines.push(`#show raw.where(block: true): set text(size: ${design.code.fontSize})`);
  if (design.code?.lineNumbers)
    lines.push(
      `#show raw.where(block: true): it => { show raw.line: l => box(width: 1.6em, align(right, text(fill: luma(150), str(l.number)))) + h(0.9em) + l.body; it }`,
    );
  if (design.code?.inlineBackground)
    lines.push(
      `#show raw.where(block: false): box.with(fill: rgb(${string(design.code.inlineBackground)}), inset: (x: 2.5pt), outset: (y: 2.5pt), radius: 2pt)`,
    );
  if (design.runningHead)
    lines.push(`#set page(header: context {
  let opening = query(heading.where(level: 1)).any(it => it.location().page() == here().page())
  let chapters = query(heading.where(level: 1, outlined: true).before(here()))
  if not opening and chapters.len() > 0 {
    set par(first-line-indent: 0pt)
    set text(size: 7.5pt, fill: luma(110))
    block(width: 100%, inset: (bottom: 3pt), stroke: (bottom: 0.4pt + ${rule}), grid(columns: (1fr, auto), ${string(title)}, chapters.last().body))
  }
})`);
  return lines;
}

/** The generated title page, used when the book has no cover image. */
function titlePage(style: string, accent: string | null, book: PrintBook): string {
  const ink = accent ?? "luma(40)";
  switch (style) {
    case "framed":
      return `#page(numbering: none, header: none, background: align(center + horizon, rect(width: 100% - 16mm, height: 100% - 16mm, stroke: 1.2pt + ${ink}, inset: 3pt, rect(width: 100%, height: 100%, stroke: 0.4pt + ${ink}))))[#set par(first-line-indent: 0pt)
#v(26%)
#align(center)[#line(length: 40%, stroke: 0.6pt + ${ink})#v(1.4em)#text(size: 24pt, weight: "bold", fill: ${ink}, ${string(book.title)})#v(1.4em)#line(length: 40%, stroke: 0.6pt + ${ink})#v(2em)#text(size: 12pt, ${string(book.author)})]
#v(2em)
${text(book.summary)}]`;
    case "band":
      return `#page(numbering: none, header: none, margin: 0pt)[#set par(first-line-indent: 0pt)
#block(width: 100%, height: 42%, fill: ${ink}, inset: (x: 18mm, bottom: 14mm), align(bottom + left)[#text(size: 26pt, weight: "bold", fill: white, ${string(book.title)})#v(0.8em)#text(size: 12pt, fill: white, ${string(book.author)})])
#pad(x: 18mm, top: 14mm)[${text(book.summary)}]]`;
    default:
      return `#page(numbering: none)[#v(30%)#align(center)[#text(size: 24pt, ${string(book.title)})#v(1em)#text(size: 12pt, ${string(book.author)})]#v(2em)${text(book.summary)}]`;
  }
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
