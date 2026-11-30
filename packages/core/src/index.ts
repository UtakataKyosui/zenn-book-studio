import {
  existsSync,
  lstatSync,
  statSync,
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
import { parse, parseDocument, stringify } from "yaml";
export { renderZenn } from "./render.ts";
import { printMarkdown, splitManuscript } from "@utakatakyosui/zenn-manuscript";
import type { PrintBook } from "./pdf.ts";

const name = "[a-z0-9][a-z0-9._-]*";
const manuscript = new RegExp(
  "^(articles/" + name + "\\.md|books/" + name + "/(" + name + "\\.md|(?:config|print)\\.yaml))$",
);

export interface BookConfig {
  title: string;
  chapters: string[];
  summary?: string;
  [key: string]: unknown;
}
export interface PrintConfig {
  size?: "B5" | "A5";
  /** Font directory relative to the book directory. */
  fontDir?: string;
  title?: string;
  author?: string;
  edition?: string;
  colophon?: string;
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
      if (id.endsWith("/config.yaml")) bookConfig(source);
      if (id.endsWith("/print.yaml")) printConfig(source);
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
        [slug, chapter].some(
          (value) => typeof value !== "string" || !new RegExp("^" + name + "$").test(value),
        )
      )
        throw Error("本または章のIDが正しくありません");
      const id = "books/" + slug + "/" + chapter + ".md";
      const path = pathFor(id);
      if (library.read(id) !== original) throw Error("原稿が更新されています。再読込してください");
      const configId = "books/" + slug + "/config.yaml";
      const configSource = library.read(configId);
      const config = bookConfig(configSource);
      const document = parseDocument(configSource);
      document.set(
        "chapters",
        config.chapters.filter((value) => value !== chapter),
      );
      const temporary = path + "." + randomUUID();
      renameSync(path, temporary);
      try {
        library.save(configId, document.toString(), configSource);
      } catch (error) {
        renameSync(temporary, path);
        throw error;
      }
      rmSync(temporary);
    },
    createChapter(slug: string, chapter: string, title: string) {
      if (
        [slug, chapter].some(
          (value) => typeof value !== "string" || !new RegExp("^" + name + "$").test(value),
        )
      )
        throw Error("本または章のIDが正しくありません");
      if (typeof title !== "string" || !title.trim()) throw Error("章のタイトルが必要です");
      const configId = "books/" + slug + "/config.yaml";
      const original = library.read(configId);
      const config = bookConfig(original);
      if (config.chapters.includes(chapter)) throw Error("同じ章が目次に登録されています");
      const id = "books/" + slug + "/" + chapter + ".md";
      const source = "---\n" + stringify({ title }) + "---\n\n";
      library.save(id, source, null);
      const document = parseDocument(original);
      document.set("chapters", [...config.chapters, chapter]);
      try {
        library.save(configId, document.toString(), original);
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

function bookConfig(source: string): BookConfig {
  const config = parse(source);
  if (
    !config ||
    typeof config.title !== "string" ||
    !Array.isArray(config.chapters) ||
    !config.chapters.every(
      (s: unknown) => typeof s === "string" && new RegExp("^" + name + "$").test(s),
    )
  ) {
    throw Error("config.yaml に title と章名の配列 chapters を指定してください");
  }
  return config;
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
  return config;
}

export interface RenderBookPdfOptions {
  /** Font directories searched in addition to the system fonts and print.yaml's fontDir. */
  fontPaths?: string[];
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const maxCoverBytes = 4 * 1024 * 1024;

/** A cover is used only when it is a regular PNG file within the size limit; otherwise the title page is generated. */
function usableCover(path: string) {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > maxCoverBytes) return false;
    const head = readFileSync(path).subarray(0, 8);
    return pngSignature.every((byte, index) => head[index] === byte);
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
  const config = bookConfig(library.read(dir + "/config.yaml"));
  const settings = library.list().includes(dir + "/print.yaml")
    ? printConfig(library.read(dir + "/print.yaml"))
    : {};
  const book: PrintBook = {
    cover: usableCover(join(library.root, dir, "cover.png")) ? "cover.png" : undefined,
    size: settings.size || "B5",
    title: settings.title || config.title,
    author: settings.author || "",
    summary: config.summary || "",
    edition: settings.edition || "",
    colophon: settings.colophon || "",
    fontDir: settings.fontDir
      ? inside(library.root, join(library.root, dir), settings.fontDir, "フォントのディレクトリ")
      : undefined,
    chapters: config.chapters.map((chapter) => {
      const { metadata, body } = splitManuscript(
        printMarkdown(library.read(dir + "/" + chapter + ".md")),
      );
      const title = metadata
        ? parse(metadata.replace(/^\uFEFF?---\r?\n|---\r?\n?$/g, ""))?.title
        : undefined;
      return { title: typeof title === "string" && title ? title : chapter, markdown: body };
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
