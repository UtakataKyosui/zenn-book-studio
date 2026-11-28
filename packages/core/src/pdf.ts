import { readFileSync } from "node:fs";
import { extname } from "node:path";
import type { PhrasingContent, Root, RootContent } from "mdast";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfm } from "micromark-extension-gfm";

export interface PrintBook {
  size: "B5" | "A5";
  title: string;
  author: string;
  summary: string;
  edition: string;
  colophon: string;
  /** Absolute directory of extra fonts, already checked to be inside the library. */
  fontDir?: string;
  chapters: { title: string; markdown: string }[];
  /** Absolute path of a local image, or null for an external URL. Throws outside the library. */
  image(src: string): string | null;
}

/** Page sizes in millimetres (JIS B5 and A5). */
const pageSizes = { B5: [182, 257], A5: [148, 210] } as const;

/** Typst project root. It does not exist on disk, so documents can only read the images mapped below. */
const workspace = "/zenn-book-studio";
const fonts = ["Source Han Serif JP", "Noto Serif CJK JP", "Hiragino Mincho ProN"];

/**
 * Typesets the book with Typst. Every piece of manuscript text is written as a Typst
 * string literal (`#"..."`), so markup and code in the manuscript are never evaluated.
 */
export async function renderTypst(
  book: PrintBook,
  extraFontPaths: string[] = [],
): Promise<Uint8Array> {
  const { NodeCompiler } = await import("@myriaddreamin/typst-ts-node-compiler");
  const fontPaths = [...(book.fontDir ? [book.fontDir] : []), ...extraFontPaths];
  const compiler = NodeCompiler.create({
    workspace,
    fontArgs: fontPaths.length ? [{ fontPaths }] : [],
  });
  const images = new Map<string, string>();
  const source = typstSource(book, (src) => {
    const path = book.image(src);
    if (!path) return null;
    let shadow = images.get(path);
    if (!shadow) {
      shadow = "/images/" + images.size + extname(path).toLowerCase();
      images.set(path, shadow);
      compiler.mapShadow(workspace + shadow, readFileSync(path));
    }
    return shadow;
  });
  const result = compiler.compile({ mainFileContent: source });
  const diagnostics = result.takeDiagnostics();
  if (!result.result) {
    const messages = diagnostics?.shortDiagnostics.map((d: { message: string }) => d.message) ?? [];
    throw Error("Typstで組版できません: " + messages.join(" / "));
  }
  return compiler.pdf(result.result);
}

/** The Typst document for a book. `image` maps an image reference to a path in the Typst project. */
export function typstSource(book: PrintBook, image: (src: string) => string | null): string {
  const writer = new TypstWriter(image);
  const [width, height] = pageSizes[book.size];
  const fontList = "(" + fonts.map(string).join(", ") + ",)";
  const lines = [
    `#set document(title: ${string(book.title)}${book.author ? ", author: " + string(book.author) : ""})`,
    `#set page(width: ${width}mm, height: ${height}mm, margin: (x: 18mm, y: 20mm), numbering: "1")`,
    `#set text(lang: "ja", font: ${fontList}, size: 9pt)`,
    `#set par(justify: true, leading: 0.9em, first-line-indent: (amount: 1em, all: true))`,
    `#show raw: set text(font: ("DejaVu Sans Mono", ..${fontList}))`,
    `#show raw.where(block: true): block.with(width: 100%, fill: luma(245), inset: 8pt, radius: 2pt)`,
    `#show heading.where(level: 1): set text(size: 18pt)`,
    `#show heading.where(level: 2): set text(size: 13pt)`,
    `#show heading.where(level: 3): set text(size: 11pt)`,
    `#show heading: set block(above: 1.6em, below: 1em)`,
    `#set image(fit: "contain")`,
    `#context if measure(text(font: ${fontList}, fallback: false, "あ")).width == 0pt { panic("日本語フォントが見つかりません。Source Han Serif JPなどをインストールするか、print.yamlのfontDirにフォントのディレクトリを指定してください") }`,
    `#page(numbering: none)[#v(30%)#align(center)[#text(size: 24pt, ${string(book.title)})#v(1em)#text(size: 12pt, ${string(book.author)})]#v(2em)${text(book.summary)}]`,
    `#outline(title: "目次", depth: 1)`,
  ];
  for (const chapter of book.chapters) {
    lines.push(
      "#pagebreak()",
      `#heading(level: 1)[${text(chapter.title)}]`,
      writer.chapter(parseChapter(chapter.markdown).children),
    );
  }
  if (book.author || book.edition || book.colophon) {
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
