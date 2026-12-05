import { parse, parseDocument, stringify } from "yaml";
import zennModel from "zenn-model";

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

export function validateSource(id: string, source: string) {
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
    if (config.fontDir)
      throw Error("オンライン版では同梱の日本語フォントを使用します。fontDirを削除してください");
  }
}
