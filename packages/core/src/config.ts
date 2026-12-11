import { parse, parseDocument, stringify } from "yaml";
import zennModel from "zenn-model";
import {
  designChoices,
  designThemes,
  isDesignTheme,
  presetNamePattern,
  printPresetsId,
  type DesignChoice,
  type UserPresets,
} from "./design.ts";
import type { PrintDesign } from "./typst.ts";

export { parseDocument, stringify };
export const chapterFileStem = /^[a-z0-9_-][a-z0-9._-]*$/;
const chapterSlug = /^[a-z0-9_-]{1,50}$/;
const numberedChapter = /^(\d+)\.([a-z0-9_-]{1,50})\.md$/;
const maxChapters = 100;
export class ChapterConflictError extends Error {}
export const coverFilenames = ["cover.png", "cover.jpeg"] as const;
export type CoverFilename = (typeof coverFilenames)[number];

export function hasJpegSignature(bytes: Uint8Array) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export interface BookConfig {
  title: string;
  chapters: string[];
  summary?: string;
  [key: string]: unknown;
}

export function parseBookConfig(source: string): BookConfig {
  const config = parse(source);
  const chapters = config?.chapters ?? [];
  // A Studio draft only needs the metadata used to read the book and locate its chapters.
  const errors = zennModel.validateBook({ title: config?.title, specifiedChapterSlugs: chapters });
  const metadataError = errors.find(({ type }) =>
    ["missing-title", "book-chapter-slugs", "book-chapters-format"].includes(type),
  );
  if (metadataError) throw Error(metadataError.message);
  if (
    !Array.isArray(chapters) ||
    !chapters.every((chapter: string) => chapterFileStem.test(chapter))
  ) {
    throw Error("config.yaml に title と章名の配列 chapters を指定してください");
  }
  return { ...config, chapters };
}

/**
 * The chapter IDs listed in config.yaml, in order, without validating the rest of the file.
 * Lets the sidebar keep the written order while the config has an unrelated problem, such as a missing title.
 */
export function listedChapters(source: string): string[] {
  try {
    const chapters = parse(source)?.chapters;
    return Array.isArray(chapters)
      ? chapters.filter(
          (chapter): chapter is string =>
            typeof chapter === "string" && chapterFileStem.test(chapter),
        )
      : [];
  } catch {
    return [];
  }
}

function numberedChapters(dir: string, files: readonly string[]) {
  return files
    .flatMap((id) => {
      const match = id.startsWith(dir) && numberedChapter.exec(id.slice(dir.length));
      return match ? [{ id, number: BigInt(match[1]), slug: match[2] }] : [];
    })
    .sort((a, b) =>
      a.number === b.number ? a.id.localeCompare(b.id) : a.number < b.number ? -1 : 1,
    );
}

/** dir is the book's repository-relative directory, with a trailing slash. */
export function orderedBookChapters(
  dir: string,
  chapters: readonly string[],
  files: readonly string[],
): { id: string; slug: string }[] {
  if (chapters.length) return chapters.map((slug) => ({ id: dir + slug + ".md", slug }));
  const seen = new Set<string>();
  return numberedChapters(dir, files).filter(({ slug }) => {
    if (seen.has(slug)) return false;
    seen.add(slug);
    return true;
  });
}

export function planChapterCreation(
  dir: string,
  source: string,
  files: readonly string[],
  chapter: string,
) {
  if (!chapterSlug.test(chapter))
    throw Error(
      "章のIDは半角英小文字・数字・ハイフン・アンダースコアの1〜50文字で入力してください",
    );
  const { chapters } = parseBookConfig(source);
  const numbered = chapters.length ? [] : numberedChapters(dir, files);
  if (chapters.includes(chapter) || numbered.some(({ slug }) => slug === chapter))
    throw new ChapterConflictError("同じ章が目次に登録されています");
  if (new Set([...chapters, ...numbered.map(({ slug }) => slug)]).size >= maxChapters)
    throw Error("本に追加できる章は100個までです");
  const last = numbered.at(-1);
  if (last) return { id: dir + (last.number + 1n) + "." + chapter + ".md", config: null };
  const document = parseDocument(source);
  document.set("chapters", [...chapters, chapter]);
  return { id: dir + chapter + ".md", config: document.toString() };
}

/** Plans renaming a chapter's ID: the file moves and, when the config lists chapters, its entry is replaced. */
export function planChapterRename(
  dir: string,
  source: string,
  files: readonly string[],
  chapter: string,
  to: string,
) {
  if (!chapterSlug.test(to))
    throw Error(
      "章のIDは半角英小文字・数字・ハイフン・アンダースコアの1〜50文字で入力してください",
    );
  const { chapters } = parseBookConfig(source);
  const from = dir + chapter + ".md";
  if (chapters.length) {
    if (!chapters.includes(chapter)) throw Error("章が目次に登録されていません");
    if (chapters.includes(to) || files.includes(dir + to + ".md"))
      throw new ChapterConflictError("同じ章が目次に登録されています");
    const document = parseDocument(source);
    document.set(
      "chapters",
      chapters.map((value) => (value === chapter ? to : value)),
    );
    return { from, to: dir + to + ".md", config: document.toString() };
  }
  const numbered = numberedChapters(dir, files);
  const match = numberedChapter.exec(chapter + ".md");
  if (!match || !numbered.some(({ id }) => id === from)) throw Error("章が見つかりません");
  const target = dir + match[1] + "." + to + ".md";
  if (numbered.some(({ slug }) => slug === to) || files.includes(target))
    throw new ChapterConflictError("同じ章が目次に登録されています");
  return { from, to: target, config: null };
}

export function configAfterChapterDeletion(source: string, chapter: string) {
  const { chapters } = parseBookConfig(source);
  if (!chapters.includes(chapter)) return null;
  const document = parseDocument(source);
  document.set(
    "chapters",
    chapters.filter((value) => value !== chapter),
  );
  return document.toString();
}

const designLength = /^\d+(\.\d+)?(mm|pt|em)$/;
const designColor = /^#[0-9a-fA-F]{6}$/;

/**
 * Checks print.yaml's `design` and returns it. Lengths and colours are restricted so they cannot inject Typst.
 * `theme` may name a user preset; whether it exists is checked when the book is typeset.
 * With `builtinTheme`, as in a user preset, `theme` must be a built-in preset.
 */
export function parseDesign(
  value: unknown,
  { builtinTheme = false }: { builtinTheme?: boolean } = {},
): PrintDesign | undefined {
  if (value === undefined || value === null) return undefined;
  const object = (v: unknown, name: string, keys: string[]) => {
    if (!v || typeof v !== "object" || Array.isArray(v))
      throw Error(`print.yaml の ${name} はオブジェクトで指定してください`);
    const unknown = Object.keys(v).find((key) => !keys.includes(key));
    if (unknown) throw Error(`print.yaml の ${name}.${unknown} は指定できません`);
    return v as Record<string, unknown>;
  };
  const length = (v: unknown, name: string) => {
    if (v === undefined) return;
    if (typeof v !== "string" || !designLength.test(v))
      throw Error(
        `print.yaml の ${name} は 18mm・9pt・0.9em のような長さ（mm / pt / em）で指定してください`,
      );
  };
  const color = (v: unknown, name: string) => {
    if (v === undefined) return;
    if (typeof v !== "string" || !designColor.test(v))
      throw Error(`print.yaml の ${name} は #rrggbb 形式の色で指定してください`);
  };
  const flag = (v: unknown, name: string) => {
    if (v !== undefined && typeof v !== "boolean")
      throw Error(`print.yaml の ${name} は true / false で指定してください`);
  };
  const choice = (key: DesignChoice) => {
    const v = design[key];
    if (v !== undefined && !(designChoices[key] as readonly unknown[]).includes(v))
      throw Error(
        `print.yaml の design.${key} は ${designChoices[key].map((c) => `"${c}"`).join("・")} のいずれかで指定してください`,
      );
  };
  const design = object(value, "design", [
    "theme",
    "margin",
    "fontSize",
    "leading",
    "indent",
    "paragraphSpacing",
    "headings",
    "accentColor",
    "linkColor",
    "headingUnderline",
    "chapterStyle",
    "sectionStyle",
    "quoteStyle",
    "tableStyle",
    "titlePage",
    "runningHead",
    "pageNumbering",
    "code",
  ]);
  if (
    design.theme !== undefined &&
    (typeof design.theme !== "string" ||
      !(isDesignTheme(design.theme) || (!builtinTheme && presetNamePattern.test(design.theme))))
  )
    throw Error(
      builtinTheme
        ? `プリセットの theme は組み込みのプリセット（${designThemes.join(" / ")}）で指定してください`
        : `print.yaml の design.theme は ${designThemes.join(" / ")} か、作成したプリセットの名前（英小文字・数字・ハイフン）で指定してください`,
    );
  if (design.margin !== undefined) {
    const margin = object(design.margin, "design.margin", ["x", "y"]);
    length(margin.x, "design.margin.x");
    length(margin.y, "design.margin.y");
  }
  length(design.fontSize, "design.fontSize");
  length(design.leading, "design.leading");
  length(design.indent, "design.indent");
  length(design.paragraphSpacing, "design.paragraphSpacing");
  if (design.headings !== undefined) {
    const headings = object(design.headings, "design.headings", ["h1", "h2", "h3"]);
    for (const key of ["h1", "h2", "h3"]) length(headings[key], "design.headings." + key);
  }
  color(design.accentColor, "design.accentColor");
  color(design.linkColor, "design.linkColor");
  flag(design.headingUnderline, "design.headingUnderline");
  flag(design.runningHead, "design.runningHead");
  // An unquoted `1` in YAML is a number.
  if (design.pageNumbering === 1) design.pageNumbering = "1";
  for (const key of Object.keys(designChoices) as DesignChoice[]) choice(key);
  if (design.code !== undefined) {
    const code = object(design.code, "design.code", [
      "background",
      "leftBorder",
      "fontSize",
      "lineNumbers",
      "inlineBackground",
    ]);
    color(code.background, "design.code.background");
    color(code.inlineBackground, "design.code.inlineBackground");
    length(code.fontSize, "design.code.fontSize");
    flag(code.leftBorder, "design.code.leftBorder");
    flag(code.lineNumbers, "design.code.lineNumbers");
  }
  return design as PrintDesign;
}

const maxUserPresets = 50;

/** Reads `.zenn-studio/print-presets.yaml`. Every preset is checked like print.yaml's `design`. */
export function parsePresets(source: string): UserPresets {
  const presets: UserPresets = new Map();
  const config = parse(source);
  if (config === null || config === undefined) return presets;
  if (typeof config !== "object" || Array.isArray(config))
    throw Error(`${printPresetsId} はYAMLオブジェクトで指定してください`);
  const unknown = Object.keys(config).find((key) => key !== "presets");
  if (unknown) throw Error(`${printPresetsId} の ${unknown} は指定できません`);
  const entries = config.presets ?? {};
  if (typeof entries !== "object" || Array.isArray(entries))
    throw Error(`${printPresetsId} の presets はオブジェクトで指定してください`);
  const names = Object.keys(entries);
  if (names.length > maxUserPresets) throw Error(`プリセットは ${maxUserPresets} 個までです`);
  for (const name of names) {
    if (!presetNamePattern.test(name))
      throw Error(
        `プリセット名「${name}」は英小文字・数字・ハイフンの40文字以内で指定してください`,
      );
    if (isDesignTheme(name))
      throw Error(`プリセット名「${name}」は組み込みのプリセットと同じ名前のため使えません`);
    const entry = entries[name];
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw Error(`プリセット「${name}」はオブジェクトで指定してください`);
    const extra = Object.keys(entry).find((key) => key !== "label" && key !== "design");
    if (extra) throw Error(`プリセット「${name}」の ${extra} は指定できません`);
    if (entry.label !== undefined && (typeof entry.label !== "string" || entry.label.length > 60))
      throw Error(`プリセット「${name}」の label は60文字以内の文字列で指定してください`);
    let design: PrintDesign | undefined;
    try {
      design = parseDesign(entry.design, { builtinTheme: true });
    } catch (error) {
      throw Error(
        `プリセット「${name}」: ` +
          (error instanceof Error ? error.message : String(error)).replace(/^print\.yaml の /, ""),
      );
    }
    presets.set(name, { label: entry.label || name, design: design ?? {} });
  }
  return presets;
}

export function validateSource(id: string, source: string) {
  if (id === printPresetsId) {
    parsePresets(source);
    return;
  }
  if (id.endsWith("/config.yaml")) {
    parseBookConfig(source);
    return;
  }
  if (!id.endsWith(".yaml")) return;
  const config = parse(source);
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw Error("設定はYAMLオブジェクトで指定してください");
  if (id.endsWith("/print.yaml")) {
    if (
      (config.size !== undefined && !["B5", "A5"].includes(config.size)) ||
      ["title", "author", "edition", "colophon", "fontDir"].some(
        (k) => config[k] !== undefined && typeof config[k] !== "string",
      )
    )
      throw Error("print.yaml の判型・文字列設定を確認してください");
    parseDesign(config.design);
    if (config.fontDir)
      throw Error("オンライン版では同梱の日本語フォントを使用します。fontDirを削除してください");
  }
}
