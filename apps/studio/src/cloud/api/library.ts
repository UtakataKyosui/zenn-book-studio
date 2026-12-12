import { Buffer } from "node:buffer";
import { articleTitles } from "../../shared/article-titles.ts";
import { bookTitles } from "../../shared/book-titles.ts";
import { orderLibraryFiles } from "../../shared/book-chapters.ts";
import { maxCoverBytes, validateCover } from "../../shared/book-cover.ts";
import { memoRead } from "../../shared/memo-read.ts";
import { libraryMetadata } from "../../shared/publication-status.ts";
import { maxLintManifestBytes, repositoryLint } from "../../shared/repository-lint.ts";
import { styleGuideStatus } from "../../shared/style-guide.ts";
import { browserBook } from "@utakatakyosui/zenn-book-core/browser";
import {
  coverFilenames,
  hasJpegSignature,
  orderedBookChapters,
  parseBookConfig,
  parseDocument,
  type CoverFilename,
} from "@utakatakyosui/zenn-book-core/config";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import {
  GithubLibrary,
  HttpError,
  imagePath,
  manuscriptPath,
  printPresetsPath,
  readStyleGuide,
  type Snapshot,
} from "../github.ts";
import { conditional, json, maxBody, slug, text, validateSource } from "./common.ts";
import { openLibrary, type PrivateHandler } from "./handler.ts";

/**
 * Versions of the responses' shapes, part of their ETags. Bump one when the code changes what
 * the same tree produces, so browsers do not keep an answer of the previous shape.
 */
const libraryVersion = "library-1";
// Older responses stripped a leading UTF-8 BOM from manuscript text.
const previewVersion = "preview-2";
const sourceVersion = "source-2";

export const getBookSnapshot: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const book = slug(new URL(request.url).searchParams.get("book"));
  const files: Record<string, string> = {};
  let size = 0;
  for (const path of library.files(snapshot).filter((p) => p.startsWith("books/" + book + "/"))) {
    files[path] = await library.read(snapshot, path);
    size += new TextEncoder().encode(files[path]).length;
    if (size > maxBody / 2) throw new HttpError(413, "本が大きすぎます");
  }
  // A book's design may name one of the writer's presets; it is parsed only when one is named.
  if (
    snapshot.entries.some(
      (e) => e.path === printPresetsPath && e.type === "blob" && e.mode === "100644",
    )
  ) {
    files[printPresetsPath] = await library.read(snapshot, printPresetsPath);
    size += new TextEncoder().encode(files[printPresetsPath]).length;
    if (size > maxBody / 2) throw new HttpError(413, "本が大きすぎます");
  }
  const configId = `books/${book}/config.yaml`;
  if (files[configId] === undefined)
    throw new HttpError(400, "本のconfig.yamlが見つかりません。原稿リポジトリを確認してください");
  validateSource(configId, files[configId]);
  const printId = `books/${book}/print.yaml`;
  // An unsaved design is typeset from the draft print.yaml sent by the editor.
  const draft = new URL(request.url).searchParams.get("print");
  if (draft !== null) {
    if (draft.length > 20000) throw new HttpError(413, "print.yamlが大きすぎます");
    files[printId] = draft;
  }
  if (files[printId] !== undefined) validateSource(printId, files[printId]);
  // An unusable cover falls back to the generated title page, as in the local PDF.
  let cover: { filename: CoverFilename; path: string; bytes: Uint8Array } | undefined;
  for (const filename of coverFilenames) {
    const path = `books/${book}/${filename}`;
    const entry = snapshot.entries.find(
      (entry) => entry.path === path && entry.type === "blob" && entry.mode === "100644",
    );
    if (!entry || (entry.size ?? 0) > maxCoverBytes) continue;
    try {
      const bytes = await library.blob(snapshot, path);
      if (filename === "cover.png") validateCover(bytes);
      else if (bytes.length > maxCoverBytes || !hasJpegSignature(bytes)) continue;
      cover = { filename, path, bytes };
      break;
    } catch {}
  }
  let document: ReturnType<typeof browserBook>;
  try {
    document = browserBook(files, book, {
      cover: cover?.filename,
      preview: new URL(request.url).searchParams.get("preview") === "1",
    });
  } catch (error) {
    // The book's own settings are wrong (e.g. a preset that was deleted); the message is for the writer.
    throw new HttpError(400, error instanceof Error ? error.message : String(error));
  }
  const images: Record<string, string> = {};
  for (const [path, shadow] of Object.entries(document.images)) {
    const bytes = path === cover?.path ? cover.bytes : await library.blob(snapshot, path);
    // The cover is already capped at upload time, so it does not use the shared image budget.
    if (path !== cover?.path) {
      size += bytes.length * 1.4;
      if (size > maxBody / 2) throw new HttpError(413, "画像を含む本が大きすぎます");
    }
    // Native base64: no string of one character per byte for a large picture.
    images[shadow] = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
      "base64",
    );
  }
  return json({ source: document.source, images });
};

async function previewBook(id: string, library: GithubLibrary, snapshot: Snapshot) {
  const dir = "books/" + id.split("/")[1] + "/";
  const configId = dir + "config.yaml";
  const source = await library.read(snapshot, configId);
  validateSource(configId, source);
  const config = parseBookConfig(source);
  // A chapter preview must not fail because of an unrelated chapter, so it skips unreadable ones.
  const tolerant = id.endsWith(".md");
  const chapters: { id: string; title: string; source: string }[] = [];
  let size = new TextEncoder().encode(source).length;
  for (const { id: chapterId, slug } of orderedBookChapters(
    dir,
    config.chapters,
    library.files(snapshot),
  )) {
    let markdown: string;
    try {
      markdown = await library.read(snapshot, chapterId);
    } catch (error) {
      if (tolerant) continue;
      throw error;
    }
    size += new TextEncoder().encode(markdown).length;
    if (size > maxBody / 2) throw new HttpError(413, "本が大きすぎます");
    const metadata = splitManuscript(markdown).metadata;
    const title: unknown = metadata
      ? parseDocument(metadata.replace(/^\uFEFF?---\r?\n|---\r?\n?$/g, "")).toJS()?.title
      : undefined;
    chapters.push({
      id: chapterId,
      title: typeof title === "string" && title.trim() ? title : slug,
      source: markdown,
    });
  }
  if (!chapters.length) throw new HttpError(400, "本に章を追加してからプレビューしてください");
  const matching = chapters.find((chapter) => chapter.id === id);
  if (id.endsWith(".md") && !matching)
    return json({ id, source: await library.read(snapshot, id) });
  const selected = matching ?? chapters[0];
  return json({
    id: selected.id,
    source: selected.source,
    book: {
      title: config.title,
      summary: typeof config.summary === "string" ? config.summary : "",
      ...([0, 1, 2, 3].includes(config.toc_depth as number) ? { tocDepth: config.toc_depth } : {}),
      chapters,
    },
  });
}

export const getPreview: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!manuscriptPath.test(id)) throw new HttpError(400, "プレビューするMarkdownを選んでください");
  // A book's preview reads several of its files, so the whole tree is its version.
  return conditional(request, previewVersion + ":" + snapshot.tree, () =>
    buildPreview(id, library, snapshot),
  );
};

async function buildPreview(id: string, library: GithubLibrary, snapshot: Snapshot) {
  if (id.startsWith("books/")) {
    if (id.endsWith(".md")) {
      try {
        return await previewBook(id, library, snapshot);
      } catch {
        // Fall back to the requested chapter alone; a broken book still previews its chapter.
      }
      return json({ id, source: await library.read(snapshot, id) });
    }
    return previewBook(id, library, snapshot);
  }
  return json({ id, source: await library.read(snapshot, id) });
}

/**
 * The dashboard's index. It depends on nothing but the branch's tree, so a browser whose copy
 * was built from the same tree gets a 304 without any manuscript being read.
 */
export const getLibrary: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  return conditional(request, libraryVersion + ":" + snapshot.tree, () =>
    libraryIndex(library, snapshot),
  );
};

async function libraryIndex(library: GithubLibrary, snapshot: Snapshot) {
  const manifest = snapshot.entries.find(
    (entry) => entry.path === "package.json" && entry.type === "blob" && entry.mode === "100644",
  );
  const readsManifest = !!manifest && (manifest.size ?? 0) <= maxLintManifestBytes;
  const files = library.files(snapshot);
  // One GraphQL query per batch instead of one REST call per file; misses fall back to REST below.
  await library.prefetch(snapshot, [
    ...(readsManifest ? ["package.json"] : []),
    ...files.filter((id) => /^(?:articles\/[^/]+\.md|books\/[^/]+\/config\.yaml)$/.test(id)),
  ]);
  const lint = readsManifest
    ? repositoryLint(new TextDecoder().decode(await library.blob(snapshot, "package.json")))
    : repositoryLint(null);
  const read = memoRead((id) => library.read(snapshot, id));
  const bookCovers = (extension: "png" | "jpeg") =>
    Object.fromEntries(
      snapshot.entries
        .filter(
          (entry) =>
            /^books\/[a-z0-9][a-z0-9._-]*\/cover\.(png|jpeg)$/.test(entry.path) &&
            entry.path.endsWith("." + extension) &&
            entry.type === "blob" &&
            entry.mode === "100644",
        )
        .map((entry) => [entry.path.split("/")[1], entry.sha]),
    );
  return json({
    files: await orderLibraryFiles(files, read),
    bookTitles: await bookTitles(files, read),
    articleTitles: await articleTitles(files, read),
    ...(await libraryMetadata(files, read)),
    lint,
    bookCovers: bookCovers("png"),
    bookJpegCovers: bookCovers("jpeg"),
    zenn: "",
    online: true,
    pdf: true,
  });
}

export const getSource: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const read = async () => text(await library.read(snapshot, id));
  const revision = library.revision(snapshot, id);
  // The blob SHA changes with the file's content, so an unchanged manuscript is not sent again.
  return revision ? conditional(request, sourceVersion + ":" + revision, read) : read();
};

export const getStyleGuide: PrivateHandler = async (_request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  return json(styleGuideStatus(await readStyleGuide(library, snapshot)));
};

/** `/images/*` and `/manuscripts/*`: a picture of the manuscript repository. */
export const getImage: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const url = new URL(request.url);
  const path = decodeURIComponent(
    url.pathname.startsWith("/images/")
      ? url.pathname.slice(1)
      : url.pathname.slice("/manuscripts/".length),
  );
  if (!imagePath.test(path) || path.split("/").includes(".."))
    throw new HttpError(400, "画像のパスが正しくありません");
  const bytes = await library.blob(snapshot, path);
  const extension = path.split(".").at(-1)!.toLowerCase();
  const headers: Record<string, string> = {
    "Content-Type": "image/" + (extension === "jpg" ? "jpeg" : extension),
  };
  // Only a URL whose revision matches the served blob is immutable; a stale one is not cached.
  const revision = url.searchParams.get("revision");
  if (revision) {
    const current = snapshot.entries.find((entry) => entry.path === path)?.sha;
    headers["Cache-Control"] =
      revision === current ? "private, max-age=31536000, immutable" : "no-store";
  }
  return new Response(bytes, { headers });
};
