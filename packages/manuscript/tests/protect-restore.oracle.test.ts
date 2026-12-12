/**
 * This oracle owns the promise that `protectMarkdown` and `restoreMarkdown` carry a manuscript body through
 * editing with its Zenn notation untouched, checked on what each call returns. It owns
 * `src/index.ts#protectMarkdown` and `src/index.ts#restoreMarkdown`, with the fence and image-size helpers they call.
 *
 * ```ts
 * const { markdown, blocks } = protectMarkdown(body, token)
 * restoreMarkdown(markdown, blocks) // → body, byte for byte, for any token
 * restoreMarkdown(edit(markdown), blocks) // → the edited text, each block back once and unchanged
 * restoreMarkdown(without(markdown, blocks[0]), blocks) // → throws an Error with a message when a marker is missing or repeated
 * protectMarkdown('@[card](https://example.com)\n続き\n').blocks // → ['@[card](https://example.com)\n']
 * protectMarkdown('<https://example.com> を参照\n続き\n').blocks // → [] (an ordinary paragraph)
 * ```
 *
 * Why does `続き` stay outside the block that holds the embed? Zenn renders `@[card](url)` as one element and the
 * next line as a paragraph of its own. A block that ran on to the next blank line would take that paragraph away
 * from the editor and from every AI rewrite. The same holds after a `$$` block, after a sized image line, and for
 * a paragraph that merely begins with `<`: Zenn shows `<https://example.com> を参照` as a link and `<T> は型`
 * as text, so neither is notation.
 *
 * A body is a list of parts: blank lines, paragraph text, code examples that only look like notation (a plain
 * fence, an indented block), and six Zenn elements, which are the blocks: a `:::` container (closed by the same
 * number of colons, or by the end of the body), a code fence with a filename, a lone `@[…](…)` line, a `$$` math
 * block (closed by a later `$$` line, or the one-line `$$x$$` form; a `$$` line with no closing one is a paragraph), a line that holds an `=NxM` image, and an HTML block that runs to the next blank line. The model is that
 * list: the body is its parts joined, the blocks are the Zenn parts in order. A marker is a `zenn-preserved` fence
 * that holds the block's id, and `protectMarkdown` pads it with blank lines that `restoreMarkdown` must take away
 * again.
 *
 * For every body and every token, `restoreMarkdown(protect(body))` is the body (round trip). For every text edit
 * outside the markers, the restored text is the edited text (edit). For every markdown that lost or repeated a
 * marker, `restoreMarkdown` throws an Error that carries a message (marker misuse). For every body, the blocks are exactly its Zenn parts, each
 * with its own lines and no others (block extent). The sources are README.md of this package, the Zenn parser
 * `zenn-markdown-html` 0.5.17 that `packages/core` renders with, the CommonMark rules for HTML blocks, and the
 * decisions recorded in each law.
 *
 * The histories are parts drawn from tables of lines, with blank-line separators and a few glued adjacencies
 * (text straight after an embed, a math block or a sized image line, a container or fence straight after text).
 * Constructed histories enter each case the probes found. The driver calls the real functions and records the
 * returned strings and whether a call threw. The check compares them with the model.
 *
 * Limits: text after `$$x$$` on the same line, the default token (the oracle always passes a token), `<!--` comments and the other CommonMark HTML block kinds that start with a
 * fixed marker, an embed with text after it on its line, a `$$` block that follows a text line directly, a `:::`
 * inside a list item, and tokens that hold
 * a line break.
 */
import * as fc from "fast-check";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import { protectMarkdown, restoreMarkdown } from "../src/index.ts";

// Tables of lines. An index into a table wraps, so every natural number is a legal choice.
const TEXT = [
  "導入の文章です。",
  "Plain English sentence.",
  "<https://example.com> を参照してください。",
  "<T> は型引数です。",
  "<b>太字</b> の説明です。",
  "前 @[card](https://example.com) 後",
  "式 $$a+b$$ をここに書く",
  "コロン : を含む文",
  "# 見出し",
  "`:::message` はコード片です。",
  "![画像](cover.png) は通常の画像です。",
];
// Lines that look like notation. They are content inside a code fence, an indented block or a container.
const LOOK = [
  ":::message",
  ":::",
  "@[card](https://example.com)",
  "$$",
  "<div>",
  "![a](b.png =1x2)",
  "普通の行",
  "```",
  "~~~",
  ":::details 題",
  "::::",
];
const INDENTED = [
  "    :::message",
  "    sample",
  "    :::",
  "    @[card](https://example.com)",
  "    $$",
];
// Content of a container. A line of only colons is content only when it is shorter than the container's own colons.
const INNER = [
  ["本文の行"],
  ["二つの", "行"],
  [""],
  ["@[card](https://example.com)"],
  ["```md", "@[card](https://example.com)", "$$", "```"],
  ["~~~", "$$", "~~~"],
  ["$$", "x", "$$"],
  ["<div>"],
  [":::"],
  ["```md", "~~~", "```"],
  ["````md", "```", "$$", "````"],
];
const TITLES = ["message", "message alert", "details 題"];
const EMBEDS = [
  "@[card](https://example.com/a)",
  "@[youtube](abcdefghijk)",
  "@[tweet](https://x.com/u/status/1)",
  "@[github](https://github.com/o/r/blob/main/a.ts)",
];
const FILENAMES = ["js:demo.js", "ts:src/a.ts", "md:a.md", "diff:b.diff"];
const PLAIN_INFO = ["", "js", "md", "ts"];
const MARKS = ["```", "~~~", "````"];
const MATH = ["x", "E = mc^2", "\\frac{a}{b}"];
const IMAGES = ["![説明](cover.png =240x150)", "![説明](cover.png =100x)"];
const BEFORE_IMAGE = ["", "前 ", "余白 =1、"];
const AFTER_IMAGE = ["", " 後", "、続く"];
// Block-level tags, and a complete tag alone on its line (CommonMark HTML blocks of the two kinds that end at a blank line).
const HTML_FIRST = ["<div>", "<table>", '<section class="note">', "</div>", "<span>", "<details>"];
const HTML_REST = ["内側の行", "<p>段落</p>", ":::message", "@[card](https://example.com)"];
const TOKEN_CHARS = "aZ09-_ .*+?()[]{}|^$\\/".split("");

const pick = <T>(table: readonly T[], index: number): T => table[index % table.length] as T;
const closesFence = (line: string, mark: string) =>
  line.length >= mark.length && line === (mark[0] as string).repeat(line.length);

const KINDS = [
  "text",
  "plainFence",
  "indented",
  "filenameFence",
  "container",
  "embed",
  "math",
  "mathLine",
  "openMath",
  "sized",
  "html",
  "openContainer",
  "openFilenameFence",
  "openPlainFence",
] as const;

const segArb = fc.record({
  k: fc.constantFrom(...KINDS),
  glue: fc.boolean(),
  extra: fc.integer({ min: 0, max: 1 }),
  word: fc.boolean(),
  lines: fc.array(fc.nat(30), { maxLength: 4 }),
  mark: fc.integer({ min: 0, max: 2 }),
  info: fc.nat(8),
  colons: fc.integer({ min: 3, max: 5 }),
  title: fc.nat(8),
  nested: fc.integer({ min: -1, max: 1 }),
  nestedLines: fc.array(fc.nat(30), { maxLength: 2 }),
  service: fc.nat(8),
  size: fc.nat(8),
});
type ValueOf<A> = A extends fc.Arbitrary<infer T> ? T : never;
type Seg = ValueOf<typeof segArb>;

const historyArb = fc.record({
  token: fc.string({ unit: fc.constantFrom(...TOKEN_CHARS), maxLength: 8 }),
  crlf: fc.boolean(),
  finalNewline: fc.boolean(),
  pick: fc.nat(8),
  mode: fc.integer({ min: 0, max: 1 }),
  edit: fc.integer({ min: 0, max: 1 }),
  segs: fc.array(segArb, { maxLength: 6 }),
});
type History = ValueOf<typeof historyArb>;

interface Part {
  kind: string;
  source: string;
  /** Whether the part is one of the six Zenn elements. */
  block: boolean;
}
interface Plan {
  token: string;
  parts: Part[];
  edits: { from: string; to: string }[];
  pick: number;
  mode: number;
}

const GLUABLE = new Set([
  "text",
  "plainFence",
  "filenameFence",
  "container",
  "sized",
  "openContainer",
  "openFilenameFence",
  "openPlainFence",
]);
const NOT_GLUED_AFTER = new Set(["html", "indented"]);

interface Rendered {
  kind: string;
  block: boolean;
  lines: string[];
  word?: string;
}

function renderSeg(seg: Seg, wordNo: number): Rendered {
  const fenced = (mark: string, info: string, closed: boolean) => {
    const body = seg.lines.map((i) => pick(LOOK, i)).filter((l) => !closesFence(l, mark));
    return { body, lines: [mark + info, ...body, ...(closed ? [mark] : [])] };
  };
  switch (seg.k) {
    case "text": {
      const chosen = seg.lines.map((i) => pick(TEXT, i));
      const word = seg.word ? `⟦W${wordNo}⟧` : undefined;
      const lines = word
        ? [`${word} 本文`, ...chosen]
        : chosen.length
          ? chosen
          : [TEXT[0] as string];
      const kind = chosen.some((l) => l.startsWith("<")) ? "text-autolink" : "text";
      return { kind, block: false, lines, word };
    }
    case "plainFence":
    case "openPlainFence": {
      const { body, lines } = fenced(
        pick(MARKS, seg.mark),
        pick(PLAIN_INFO, seg.info),
        seg.k === "plainFence",
      );
      const look = body.some((l) => l !== "普通の行");
      const kind = seg.k === "plainFence" ? "plain-fence" : "open-plain-fence";
      return { kind: look ? `${kind}-lookalike` : kind, block: false, lines };
    }
    case "filenameFence":
    case "openFilenameFence": {
      const { lines } = fenced(
        pick(MARKS, seg.mark),
        pick(FILENAMES, seg.info),
        seg.k === "filenameFence",
      );
      return {
        kind: seg.k === "filenameFence" ? "filename-fence" : "open-filename-fence",
        block: true,
        lines,
      };
    }
    case "indented": {
      const lines = (seg.lines.length ? seg.lines : [0]).map((i) => pick(INDENTED, i));
      return { kind: "indented", block: false, lines };
    }
    case "container":
    case "openContainer": {
      const colons = ":".repeat(seg.colons);
      const keep = (limit: number) => (line: string) =>
        !(/^:+$/.test(line) && line.length >= limit);
      const items = seg.lines.flatMap((i) => pick(INNER, i)).filter(keep(seg.colons));
      const nested = seg.colons >= 4 && seg.nested >= 0;
      const inner = ":".repeat(seg.colons - 1);
      const lines = [
        colons + pick(TITLES, seg.title),
        ...items,
        ...(nested
          ? [
              inner + pick(TITLES, seg.title + 1),
              ...seg.nestedLines.flatMap((i) => pick(INNER, i)).filter(keep(seg.colons - 1)),
              inner,
            ]
          : []),
        ...(seg.k === "container" ? [colons] : []),
      ];
      const kind =
        seg.k === "openContainer" ? "open-container" : nested ? "nested-container" : "container";
      return { kind, block: true, lines };
    }
    case "embed":
      return { kind: "embed", block: true, lines: [pick(EMBEDS, seg.service)] };
    case "math":
      return {
        kind: "math",
        block: true,
        lines: ["$$", ...(seg.lines.length ? seg.lines : [0]).map((i) => pick(MATH, i)), "$$"],
      };
    case "mathLine":
      return { kind: "math-line", block: true, lines: [`$$${pick(MATH, seg.size)}$$`] };
    case "openMath":
      // A `$$` line with no closing `$$` after it is a paragraph in Zenn, not a math block.
      return {
        kind: "open-math",
        block: false,
        lines: ["$$", ...(seg.lines.length ? seg.lines : [0]).map((i) => pick(MATH, i))],
      };
    case "sized":
      return {
        kind: "sized",
        block: true,
        lines: [
          pick(BEFORE_IMAGE, seg.info) + pick(IMAGES, seg.size) + pick(AFTER_IMAGE, seg.title),
        ],
      };
    case "html":
      return {
        kind: "html",
        block: true,
        lines: [pick(HTML_FIRST, seg.info), ...seg.lines.map((i) => pick(HTML_REST, i))],
      };
  }
}

const CONTAINER_SEG: Seg = {
  k: "container",
  glue: false,
  extra: 0,
  word: false,
  lines: [0],
  mark: 0,
  info: 0,
  colons: 3,
  title: 0,
  nested: -1,
  nestedLines: [],
  service: 0,
  size: 0,
};

/**
 * The grammar's renderer: it lays the parts out with legal separators and says which parts are Zenn elements.
 * A part is separated from the previous one by a blank line, except where Zenn still reads the same elements: a
 * text line, container or fence straight after a part that has closed, and text straight after an embed or a math
 * block. The `open…` parts run to the end of the body, so nothing follows them.
 */
function render(history: History, ensureBlock: boolean): Plan {
  const eol = history.crlf ? "\r\n" : "\n";
  const open = history.segs.findIndex((s) => s.k.startsWith("open"));
  let segs = open < 0 ? history.segs : history.segs.slice(0, open + 1);
  if (ensureBlock && !segs.some((s) => renderSeg(s, 0).block)) segs = [CONTAINER_SEG, ...segs];
  const parts: Part[] = [];
  const edits: Plan["edits"] = [];
  let previous: Seg | undefined;
  segs.forEach((seg, index) => {
    const rendered = renderSeg(seg, index);
    const glued =
      previous !== undefined &&
      seg.glue &&
      seg.extra === 0 &&
      GLUABLE.has(seg.k) &&
      !NOT_GLUED_AFTER.has(previous.k);
    const blanks = previous === undefined ? 0 : glued ? 0 : 1 + seg.extra;
    for (let i = 0; i < blanks; i++) parts.push({ kind: "blank", source: eol, block: false });
    parts.push({
      kind: rendered.kind,
      block: rendered.block,
      source: rendered.lines.map((line) => line + eol).join(""),
    });
    if (rendered.word) {
      edits.push({
        from: rendered.word,
        to: history.edit === 0 ? `新しい段落\n\n${rendered.word}` : `${rendered.word}（追記）`,
      });
    }
    previous = seg;
  });
  const last = parts.at(-1);
  if (last && !history.finalNewline) last.source = last.source.slice(0, -eol.length);
  return { token: history.token, parts, edits, pick: history.pick, mode: history.mode };
}

const bodyOf = (plan: Plan) => plan.parts.map((p) => p.source).join("");
const applyEdits = (text: string, edits: Plan["edits"]) =>
  edits.reduce((acc, e) => acc.split(e.from).join(e.to), text);
const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The declared states a plan enters. A predicate over the plan, so it cannot follow production. */
function statesOf(plan: Plan): string[] {
  const states = new Set<string>();
  const kinds = plan.parts.map((p) => p.kind);
  const hasBlock = plan.parts.some((p) => p.block);
  kinds.forEach((kind, i) => {
    const next = kinds[i + 1] ?? "";
    if (kind === "container" && next.startsWith("text")) states.add("container-then-text");
    if (kind === "embed" && next.startsWith("text")) states.add("embed-then-text");
    if ((kind === "math" || kind === "math-line") && next.startsWith("text"))
      states.add("math-then-text");
    if (kind === "sized" && next.startsWith("text")) states.add("sized-then-text");
    if (
      (kind === "container" || kind === "nested-container") &&
      (next === "container" || next === "nested-container")
    )
      states.add("adjacent-containers");
    if (kind === "html") states.add("html-block");
    if (kind === "math-line") states.add("math-one-line");
    if (kind === "open-math") states.add("unclosed-math");
    if (kind === "text-autolink") states.add("autolink-line");
    if (kind === "indented") states.add("indented-code");
    if (kind.startsWith("plain-fence") && kind.endsWith("lookalike")) states.add("fence-lookalike");
    if (kind === "open-container") states.add("unclosed-container");
    if (kind === "open-filename-fence") states.add("unclosed-filename-fence");
    if (kind === "nested-container") states.add("nested-container");
    if (kind === "filename-fence") states.add("filename-fence");
  });
  const last = plan.parts.at(-1);
  if (last?.block && !last.source.endsWith("\n")) states.add("block-at-eof");
  if (last?.kind === "html") states.add("html-at-eof");
  if (hasBlock && plan.parts.some((p) => p.source.includes("\r\n"))) states.add("crlf-block");
  if (hasBlock && /[.*+?^${}()|[\]\\]/.test(plan.token)) states.add("regex-token");
  return [...states];
}

const STATES = [
  "container-then-text",
  "embed-then-text",
  "math-then-text",
  "math-one-line",
  "unclosed-math",
  "sized-then-text",
  "adjacent-containers",
  "html-block",
  "autolink-line",
  "indented-code",
  "fence-lookalike",
  "unclosed-container",
  "unclosed-filename-fence",
  "nested-container",
  "filename-fence",
  "block-at-eof",
  "html-at-eof",
  "crlf-block",
  "regex-token",
];

const s = (over: Partial<Seg>): Seg => ({ ...CONTAINER_SEG, ...over });
const text = (over: Partial<Seg> = {}): Seg => s({ k: "text", word: true, lines: [0], ...over });

const constructed = [
  {
    name: "container-then-text",
    enters: ["container-then-text"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ lines: [0, 1] }), text({ glue: true })],
    }),
  },
  {
    name: "embed-then-text",
    enters: ["embed-then-text"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "embed" }), text({ glue: true, word: false, lines: [0] })],
    }),
  },
  {
    name: "math-then-text",
    enters: ["math-then-text"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ k: "math", lines: [0] }), text({ glue: true, word: false, lines: [1] })],
    }),
  },
  {
    name: "math-one-line",
    enters: ["math-one-line"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ k: "mathLine", size: 1 }), text({ glue: true, word: false, lines: [1] })],
    }),
  },
  {
    name: "unclosed-math",
    enters: ["unclosed-math"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ lines: [0] }), s({ k: "openMath", lines: [0, 1] })],
    }),
  },
  {
    name: "sized-then-text",
    enters: ["sized-then-text"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ k: "sized", info: 1 }), text({ glue: true, word: false, lines: [0] })],
    }),
  },
  {
    name: "adjacent-containers",
    enters: ["adjacent-containers"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ lines: [0] }), s({ glue: true, lines: [1] })],
    }),
  },
  {
    name: "html-block",
    enters: ["html-block"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "html", lines: [0, 1] }), text({ word: false, lines: [0] })],
    }),
  },
  {
    name: "autolink-line",
    enters: ["autolink-line"],
    build: (g: History): History => ({
      ...g,
      segs: [text({ lines: [2, 3, 4] }), s({ lines: [0] })],
    }),
  },
  {
    name: "indented-code",
    enters: ["indented-code"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "indented", lines: [0, 1, 2] }), text({ word: false, lines: [0] })],
    }),
  },
  {
    name: "fence-lookalike",
    enters: ["fence-lookalike"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ k: "plainFence", mark: 2, lines: [0, 2, 3, 7] }), s({ lines: [0] })],
    }),
  },
  {
    name: "unclosed-container",
    enters: ["unclosed-container"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "openContainer", lines: [0, 2, 0] })],
    }),
  },
  {
    name: "unclosed-filename-fence",
    enters: ["unclosed-filename-fence"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "openFilenameFence", mark: 1, lines: [0, 1] })],
    }),
  },
  {
    name: "nested-container",
    enters: ["nested-container"],
    build: (g: History): History => ({
      ...g,
      segs: [s({ colons: 4, nested: 0, lines: [0], nestedLines: [4] }), text({ glue: true })],
    }),
  },
  {
    name: "filename-fence",
    enters: ["filename-fence"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "filenameFence", glue: true, mark: 1, lines: [0, 1, 7] })],
    }),
  },
  {
    name: "html-at-eof",
    enters: ["html-at-eof"],
    build: (g: History): History => ({
      ...g,
      segs: [text(), s({ k: "html", lines: [0, 1] })],
    }),
  },
  {
    name: "block-at-eof",
    enters: ["block-at-eof"],
    build: (g: History): History => ({
      ...g,
      finalNewline: false,
      segs: [text(), s({ lines: [0] })],
    }),
  },
  {
    name: "crlf-block",
    enters: ["crlf-block"],
    build: (g: History): History => ({
      ...g,
      crlf: true,
      segs: [text(), s({ lines: [0, 1] }), text({ glue: true })],
    }),
  },
  {
    name: "regex-token",
    enters: ["regex-token"],
    build: (g: History): History => ({
      ...g,
      token: ".*(",
      segs: [s({ lines: [0] }), text()],
    }),
  },
];

const generated = {
  arbitrary: historyArb,
  states: STATES,
  runs: 100,
  fixedSeeds: [1],
  bases: 2,
  constructed,
};

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const find = (trace: ReadonlyArray<Observation>, checkpoint: string) =>
  trace.find((o) => o.checkpoint === checkpoint)?.value;
const recorded =
  (checkpoint: string, law: string) =>
  (_plan: Plan, trace: ReadonlyArray<Observation>, expected: unknown) =>
    differs(checkpoint, law, find(trace, checkpoint), expected) ?? pass;
const mapObservation = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: Record<string, unknown>) => unknown,
) =>
  trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value: change(recordOf(o.value)) } : o));

oracleProperty({
  id: "round trip",
  law: {
    statement:
      "For every manuscript body and every token, restoreMarkdown of protectMarkdown's markdown and blocks returns the body byte for byte, in LF and CRLF, with or without a final newline.",
    authority:
      "packages/manuscript/README.md, restoreMarkdown: puts the protected blocks back as their original notation. Decision by UtakataKyosui (GitHub UtakataKyosui), 2026-12-12: an unedited protect then restore returns the body exactly, and a token may be any string.",
    limits:
      "Tokens that hold a line break are not generated. The body is the grammar's parts only: bodies with a lone carriage return or a form feed are not generated.",
  },
  owns: ["src/index.ts#protectMarkdown", "src/index.ts#restoreMarkdown"],
  histories: generated,
  resolve: (history: History) => render(history, false),
  reached: (plan: Plan) => statesOf(plan),
  model: (plan: Plan) => ({ text: bodyOf(plan) }),
  driver: (plan: Plan, observe) => {
    try {
      const { markdown, blocks } = protectMarkdown(bodyOf(plan), plan.token);
      observe("restored", { text: restoreMarkdown(markdown, blocks) });
    } catch (error) {
      observe("restored", { error: describe(error) });
    }
  },
  check: recorded("restored", "round trip"),
  calibrations: [
    {
      name: "a restore that adds a final newline",
      law: "round trip",
      history: { constructed: "container-then-text" },
      corrupt: (trace: ReadonlyArray<Observation>) =>
        mapObservation(trace, "restored", (v) => ({ text: String(v.text) + "\n" })),
    },
  ],
});

oracleProperty({
  id: "edit",
  law: {
    statement:
      "For every manuscript body, every token and every edit of the paragraph text outside the markers (a suffix on a word, or a new paragraph before it), restoreMarkdown returns the body with the same edit applied: each block is back once, in place, byte for byte.",
    authority:
      "packages/manuscript/README.md, protectMarkdown and restoreMarkdown, and tests/index.test.ts 'Zennブロックを保護して本文の編集後も元の記法を復元する'. Decision by UtakataKyosui (GitHub UtakataKyosui), 2026-12-12: blank lines around the markers are not part of the edit.",
    limits:
      "Edits that add or remove line breaks next to a marker, edits inside a block and edits that move a marker are not generated. The edit words sit at the start of a line.",
  },
  owns: ["src/index.ts#protectMarkdown", "src/index.ts#restoreMarkdown"],
  histories: generated,
  resolve: (history: History) => render(history, false),
  reached: (plan: Plan) => statesOf(plan),
  model: (plan: Plan) => ({ text: applyEdits(bodyOf(plan), plan.edits) }),
  driver: (plan: Plan, observe) => {
    try {
      const { markdown, blocks } = protectMarkdown(bodyOf(plan), plan.token);
      observe("restored", { text: restoreMarkdown(applyEdits(markdown, plan.edits), blocks) });
    } catch (error) {
      observe("restored", { error: describe(error) });
    }
  },
  check: recorded("restored", "edit"),
  calibrations: [
    {
      name: "an edit that is lost",
      law: "edit",
      history: { constructed: "container-then-text" },
      corrupt: (trace: ReadonlyArray<Observation>) =>
        mapObservation(trace, "restored", (v) => ({ text: String(v.text).replace("本文", "") })),
    },
  ],
});

oracleProperty({
  id: "marker misuse",
  law: {
    statement:
      "For every manuscript body with at least one block and every token, a markdown in which one marker (a zenn-preserved fence holding the block's id) is removed, or repeated once more, makes restoreMarkdown throw an Error that carries a message.",
    authority:
      "packages/manuscript/README.md, restoreMarkdown: it throws when a protected block was deleted or duplicated.",
    limits:
      "The message is not checked. Markers that were edited inside, or whose fence was changed, are not generated.",
  },
  owns: ["src/index.ts#protectMarkdown", "src/index.ts#restoreMarkdown"],
  histories: generated,
  resolve: (history: History) => render(history, true),
  reached: (plan: Plan) => statesOf(plan),
  model: () => ({ threw: true, isError: true, hasMessage: true }),
  driver: (plan: Plan, observe) => {
    const { markdown, blocks } = protectMarkdown(bodyOf(plan), plan.token);
    const target = blocks[plan.pick % blocks.length];
    const lines = markdown.split("\n");
    const at = lines.indexOf(target?.id ?? "");
    if (at < 1) {
      observe("misuse", { error: "marker not found" });
      return;
    }
    const marker = lines.slice(at - 1, at + 2);
    if (plan.mode === 0) lines.splice(at - 1, 3);
    else lines.splice(at + 2, 0, ...marker);
    try {
      restoreMarkdown(lines.join("\n"), blocks);
      observe("misuse", { threw: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      observe("misuse", {
        threw: true,
        isError: error instanceof Error,
        hasMessage: message.length > 0,
      });
    }
  },
  check: recorded("misuse", "marker misuse"),
  calibrations: [
    {
      name: "a restore that accepts the missing marker",
      law: "marker misuse",
      history: { constructed: "container-then-text" },
      corrupt: (trace: ReadonlyArray<Observation>) =>
        mapObservation(trace, "misuse", () => ({ threw: false })),
    },
  ],
});

oracleProperty({
  id: "block extent",
  law: {
    statement:
      "For every manuscript body and every token, protectMarkdown returns, in order, one block for each Zenn element of the body (a container up to its closing colons or the end, a code fence with a filename, a lone embed line, a math block, a line with an =NxM image, an HTML block up to the next blank line), each with exactly its own lines. No other line is in a block: not a plain code fence, not indented code, not a paragraph that begins with <, and not the line after an element.",
    authority:
      "Zenn's parser, zenn-markdown-html 0.5.17 (rendering of the same inputs, probed 2026-12-12); CommonMark 0.31 section 4.6 for HTML blocks. Decision by UtakataKyosui (GitHub UtakataKyosui), 2026-12-12: Zenn's parser decides what is notation, HTML blocks stay protected up to the next blank line, and a sized image protects its line only.",
    limits:
      "The one-line $$x$$ form, <!-- comments and the other CommonMark HTML block kinds, an embed with text after it on its line, a $$ block straight after a text line, a ::: inside a list item, and closing-looking lines in a fence inside a container are not generated. The block ids are not checked.",
  },
  owns: ["src/index.ts#protectMarkdown", "src/index.ts#restoreMarkdown"],
  histories: generated,
  resolve: (history: History) => render(history, false),
  reached: (plan: Plan) => statesOf(plan),
  model: (plan: Plan) => ({ raws: plan.parts.filter((p) => p.block).map((p) => p.source) }),
  driver: (plan: Plan, observe) => {
    try {
      observe("blocks", {
        raws: protectMarkdown(bodyOf(plan), plan.token).blocks.map((b) => b.raw),
      });
    } catch (error) {
      observe("blocks", { error: describe(error) });
    }
  },
  check: recorded("blocks", "block extent"),
  calibrations: [
    {
      name: "a block that runs on into the next line",
      law: "block extent",
      history: { constructed: "embed-then-text" },
      corrupt: (trace: ReadonlyArray<Observation>) =>
        mapObservation(trace, "blocks", (v) => ({
          raws: [...(Array.isArray(v.raws) ? (v.raws as string[]) : []), "余分な行\n"],
        })),
    },
  ],
});
