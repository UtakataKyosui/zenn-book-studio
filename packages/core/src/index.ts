import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { parse, stringify } from "yaml";
import {
  chapterFileStem,
  configAfterChapterDeletion,
  coverFilenames,
  hasJpegSignature,
  orderedBookChapters,
  parseBookConfig,
  parseDesign,
  parsePresets,
  planChapterCreation,
  planChapterRename,
} from "./config.ts";
export { parsePresets } from "./config.ts";
export type { BookConfig } from "./config.ts";
export { renderZenn } from "./render.ts";
export {
  designChoices,
  designDefaults,
  designThemes,
  isDesignTheme,
  presetNamePattern,
  printPresetsId,
  resolveDesign,
  type DesignChoice,
  type DesignTheme,
  type UserPreset,
  type UserPresets,
} from "./design.ts";
import { printPresetsId, usesUserPreset } from "./design.ts";
import { printMarkdown, splitManuscript } from "@utakatakyosui/zenn-manuscript";
import type { PrintBook, PrintDesign } from "./pdf.ts";

const name = "[a-z0-9][a-z0-9._-]*";
const manuscript = new RegExp(
  "^(articles/" +
    name +
    "\\.md|books/" +
    name +
    "/([a-z0-9_-][a-z0-9._-]*\\.md|(?:config|print)\\.yaml)|\\.zenn-studio/print-presets\\.yaml)$",
);
export interface PrintConfig {
  size?: "B5" | "A5";
  /** Font directory relative to the book directory. */
  fontDir?: string;
  title?: string;
  author?: string;
  edition?: string;
  colophon?: string;
  design?: PrintDesign;
}
export interface Library {
  root: string;
  list(): string[];
  read(id: string): string;
  save(id: string, source: string, original: string | null): void;
  createBook(slug: string, title: string): void;
  /** Renames the book directory, keeping every file in it. */
  renameBook(from: string, to: string): void;
  createChapter(slug: string, chapter: string, title: string): string;
  deleteChapter(slug: string, chapter: string, original: string): void;
  /** Changes a chapter's ID, moving its file and updating the config. Returns the new file ID. */
  renameChapter(slug: string, chapter: string, to: string): string;
}

export function openLibrary(directory: string): Library {
  const root = realpathSync(directory);
  function pathFor(id: string) {
    if (!manuscript.test(id)) throw Error("原稿のパスが正しくありません");
    let path = root;
    for (const piece of id.split("/")) {
      path = join(path, piece);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error("リンクは原稿に指定できません");
    }
    return path;
  }
  function entries(dir: string) {
    if (!existsSync(dir) || lstatSync(dir).isSymbolicLink()) return [];
    return readdirSync(dir, { withFileTypes: true });
  }
  function files(folder: string) {
    return entries(join(root, folder))
      .filter((e) => e.isFile())
      .map((e) => folder + "/" + e.name)
      .filter((id) => manuscript.test(id))
      .sort();
  }
  const library: Library = {
    root,
    list() {
      const books = entries(join(root, "books"))
        .filter((e) => e.isDirectory())
        .flatMap((e) => files("books/" + e.name));
      return [...files("articles"), ...books];
    },
    read(id: string) {
      return readFileSync(pathFor(id), "utf8");
    },
    save(id: string, source: string, original: string | null) {
      const path = pathFor(id);
      if (typeof source !== "string") throw Error("本文が必要です");
      if (id.endsWith("/config.yaml")) parseBookConfig(source);
      if (id.endsWith("/print.yaml")) printConfig(source);
      if (id === printPresetsId) parsePresets(source);
      if (original === null) {
        mkdirSync(dirname(path), { recursive: true });
        try {
          writeFileSync(path, source, { flag: "wx" });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST")
            throw Error("同じ名前のファイルが既にあります");
          throw error;
        }
      } else {
        if (readFileSync(path, "utf8") !== original)
          throw Error("原稿が更新されています。再読込してください");
        const tmp = path + "." + randomUUID();
        try {
          writeFileSync(tmp, source, { flag: "wx", mode: lstatSync(path).mode });
          renameSync(tmp, path);
        } finally {
          rmSync(tmp, { force: true });
        }
      }
    },
    createBook(slug: string, title: string) {
      if (typeof slug !== "string" || !new RegExp("^" + name + "$").test(slug))
        throw Error("本のIDが正しくありません");
      if (typeof title !== "string" || !title.trim()) throw Error("書名が必要です");
      library.save(
        "books/" + slug + "/config.yaml",
        stringify({ title, summary: "", topics: [], published: false, price: 0, chapters: [] }),
        null,
      );
    },
    renameBook(from: string, to: string) {
      if (
        [from, to].some(
          (value) => typeof value !== "string" || !new RegExp("^" + name + "$").test(value),
        )
      )
        throw Error("本のIDが正しくありません");
      const books = entries(join(root, "books"));
      if (!books.some((e) => e.isDirectory() && e.name === from)) throw Error("本が見つかりません");
      if (books.some((e) => e.name === to)) throw Error("同じIDの本が既にあります");
      renameSync(join(root, "books", from), join(root, "books", to));
    },
    deleteChapter(slug: string, chapter: string, original: string) {
      if (
        typeof slug !== "string" ||
        !new RegExp("^" + name + "$").test(slug) ||
        typeof chapter !== "string" ||
        !chapterFileStem.test(chapter)
      )
        throw Error("本または章のIDが正しくありません");
      const id = "books/" + slug + "/" + chapter + ".md";
      const path = pathFor(id);
      if (library.read(id) !== original) throw Error("原稿が更新されています。再読込してください");
      const configId = "books/" + slug + "/config.yaml";
      const configSource = library.read(configId);
      const config = configAfterChapterDeletion(configSource, chapter);
      const temporary = path + "." + randomUUID();
      renameSync(path, temporary);
      try {
        if (config !== null) library.save(configId, config, configSource);
      } catch (error) {
        renameSync(temporary, path);
        throw error;
      }
      rmSync(temporary);
    },
    renameChapter(slug: string, chapter: string, to: string) {
      if (
        typeof slug !== "string" ||
        !new RegExp("^" + name + "$").test(slug) ||
        typeof chapter !== "string" ||
        !chapterFileStem.test(chapter) ||
        typeof to !== "string"
      )
        throw Error("本または章のIDが正しくありません");
      const dir = "books/" + slug + "/";
      const configId = dir + "config.yaml";
      const configSource = library.read(configId);
      const plan = planChapterRename(dir, configSource, files(dir.slice(0, -1)), chapter, to);
      const from = pathFor(plan.from);
      const target = pathFor(plan.to);
      if (existsSync(target)) throw Error("同じ章が目次に登録されています");
      renameSync(from, target);
      try {
        if (plan.config !== null) library.save(configId, plan.config, configSource);
      } catch (error) {
        renameSync(target, from);
        throw error;
      }
      return plan.to;
    },
    createChapter(slug: string, chapter: string, title: string) {
      if (
        typeof slug !== "string" ||
        !new RegExp("^" + name + "$").test(slug) ||
        typeof chapter !== "string"
      )
        throw Error("本または章のIDが正しくありません");
      if (typeof title !== "string" || !title.trim()) throw Error("章のタイトルが必要です");
      const dir = "books/" + slug + "/";
      const configId = dir + "config.yaml";
      const original = library.read(configId);
      const { id, config } = planChapterCreation(dir, original, files(dir.slice(0, -1)), chapter);
      const source = "---\n" + stringify({ title }) + "---\n\n";
      library.save(id, source, null);
      try {
        if (config !== null) library.save(configId, config, original);
      } catch (error) {
        // Remove only the new, unchanged file if the config could not be saved.
        if (library.read(id) === source) rmSync(pathFor(id));
        throw error;
      }
      return id;
    },
  };
  return library;
}

function printConfig(source: string): PrintConfig {
  const config = parse(source);
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    (config.size !== undefined && !["B5", "A5"].includes(config.size)) ||
    ["title", "author", "edition", "colophon", "fontDir"].some(
      (key) => config[key] !== undefined && typeof config[key] !== "string",
    )
  ) {
    throw Error(
      "print.yaml はsize（B5 / A5）とtitle・author・edition・colophon・fontDir（文字列）で指定してください",
    );
  }
  parseDesign(config.design);
  return config;
}

export interface RenderBookPdfOptions {
  /** Font directories searched in addition to the system fonts and print.yaml's fontDir. */
  fontPaths?: string[];
  /** Typesets this print.yaml text instead of the saved one, to check an unsaved design. */
  printSource?: string;
  /** Typesets only the start of the first chapter. */
  preview?: boolean;
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const maxCoverBytes = 4 * 1024 * 1024;

function usableCover(path: string, jpeg: boolean) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > maxCoverBytes) return false;
    const head = readFileSync(path).subarray(0, 8);
    return jpeg
      ? hasJpegSignature(head)
      : pngSignature.every((byte, index) => head[index] === byte);
  } catch {
    return false;
  }
}

/** Typesets the front page, table of contents, chapters, and colophon with Typst. */
export async function renderBookPdf(
  library: Library,
  slug: string,
  options: RenderBookPdfOptions = {},
): Promise<Uint8Array> {
  const dir = "books/" + slug;
  const config = parseBookConfig(library.read(dir + "/config.yaml"));
  const files = library.list();
  const printSource =
    options.printSource ??
    (files.includes(dir + "/print.yaml") ? library.read(dir + "/print.yaml") : undefined);
  const settings = printSource === undefined ? {} : printConfig(printSource);
  const bookDir = join(library.root, dir);
  const cover = coverFilenames.find(
    (name) =>
      existsSync(join(bookDir, name)) &&
      usableCover(inside(library.root, bookDir, name, "画像"), name === "cover.jpeg"),
  );
  const book: PrintBook = {
    cover,
    size: settings.size || "B5",
    title: settings.title || config.title,
    author: settings.author || "",
    summary: config.summary || "",
    edition: settings.edition || "",
    colophon: settings.colophon || "",
    design: settings.design,
    // Only a book that names a created preset depends on the shared presets file.
    presets: usesUserPreset(settings.design) ? readPresets(library) : undefined,
    preview: options.preview,
    fontDir: settings.fontDir
      ? inside(library.root, join(library.root, dir), settings.fontDir, "フォントのディレクトリ")
      : undefined,
    chapters: orderedBookChapters(dir + "/", config.chapters, files).map(({ id, slug }) => {
      const { metadata, body } = splitManuscript(printMarkdown(library.read(id)));
      const title = metadata
        ? parse(metadata.replace(/^\uFEFF?---\r?\n|---\r?\n?$/g, ""))?.title
        : undefined;
      return { title: typeof title === "string" && title ? title : slug, markdown: body };
    }),
    image(src) {
      if (/^(?:[a-z]+:|\/\/)/i.test(src)) return null;
      return src.startsWith("/")
        ? inside(library.root, library.root, src.replace(/^\/+/, ""), "画像")
        : inside(library.root, join(library.root, dir), src, "画像");
    },
  };
  const { renderTypst } = await import("./pdf.ts");
  return renderTypst(book, options.fontPaths);
}

/** The writer's presets, or none when the library has no presets file. */
function readPresets(library: Library) {
  let source: string;
  try {
    source = library.read(printPresetsId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  return parsePresets(source);
}

/** Resolves a path from a manuscript and rejects anything that ends up outside the library. */
function inside(root: string, base: string, path: string, label: string) {
  let resolved: string;
  try {
    resolved = realpathSync(resolve(base, path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw Error(label + "が見つかりません");
    throw error;
  }
  if (!resolved.startsWith(root + sep)) throw Error(label + "が原稿ディレクトリの外にあります");
  return resolved;
}
