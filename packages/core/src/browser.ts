import { parse } from "yaml";
import { printMarkdown, splitManuscript } from "@utakatakyosui/zenn-manuscript";
import {
  orderedBookChapters,
  parseBookConfig,
  parseDesign,
  parsePresets,
  validateSource,
  type CoverFilename,
} from "./config.ts";
import { typstSource, type PrintBook } from "./typst.ts";

export { parseDesign, parsePresets };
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

/** Portable inputs for the browser's isolated Wasm compiler. */
export interface BrowserBook {
  source: string;
  images: Record<string, string>;
}

export function browserBook(
  files: Record<string, string>,
  slug: string,
  options: { cover?: boolean | CoverFilename; preview?: boolean } = {},
): BrowserBook {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) throw Error("本のIDが正しくありません");
  const dir = "books/" + slug + "/";
  const read = (id: string) => {
    if (typeof files[id] !== "string") throw Error("原稿が見つかりません: " + id);
    return files[id];
  };
  const configSource = read(dir + "config.yaml");
  const config = parseBookConfig(configSource);
  const printSource = files[dir + "print.yaml"];
  if (printSource !== undefined) validateSource(dir + "print.yaml", printSource);
  const settings = printSource === undefined ? {} : parse(printSource);
  const design = parseDesign(settings.design);
  const images: Record<string, string> = {};
  const book: PrintBook = {
    cover: options.cover === true ? "cover.png" : options.cover || undefined,
    size: settings.size || "B5",
    title: settings.title || config.title,
    author: settings.author || "",
    summary: config.summary || "",
    edition: settings.edition || "",
    colophon: settings.colophon || "",
    design,
    // Only a book that names a created preset depends on the shared presets file.
    presets:
      usesUserPreset(design) && files[printPresetsId] !== undefined
        ? parsePresets(files[printPresetsId])
        : undefined,
    preview: options.preview,
    chapters: orderedBookChapters(dir, config.chapters, Object.keys(files)).map(({ id, slug }) => {
      const { metadata, body } = splitManuscript(printMarkdown(read(id)));
      const title = metadata
        ? parse(metadata.replace(/^\uFEFF?---\r?\n|---\r?\n?$/g, ""))?.title
        : undefined;
      return { title: typeof title === "string" && title ? title : slug, markdown: body };
    }),
    image(src) {
      if (/^(?:[a-z]+:|\/\/)/i.test(src)) return null;
      const path = decodeURIComponent(
        new URL(src, "https://manuscripts.invalid/" + dir).pathname.slice(1),
      );
      if (
        !/^(?:images\/|books\/|articles\/)[a-zA-Z0-9/_.-]+\.(png|jpe?g|gif|webp)$/i.test(path) ||
        path.split("/").includes("..")
      )
        throw Error("画像のパスが正しくありません");
      images[path] ??=
        "/images/" + Object.keys(images).length + "." + path.split(".").at(-1)!.toLowerCase();
      return images[path];
    },
  };
  return { source: typstSource(book, (src) => book.image(src)), images };
}
