import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  RenameBookBody,
  RenameChapterBody,
  UpdateBookCoverBody,
  UploadImageBody,
  WriteSourceBody,
} from "../../shared/api.zod.ts";
import { maxSourceBody } from "../../shared/body-limits.ts";
import { decodeCover } from "../../shared/book-cover.ts";
import { decodeImage } from "../../shared/image-upload.ts";
import { decode } from "../../shared/validate.ts";
import {
  ChapterConflictError,
  chapterFileStem,
  configAfterChapterDeletion,
  planChapterCreation,
  planChapterRename,
  stringify,
} from "@utakatakyosui/zenn-book-core/config";
import { HttpError } from "../github.ts";
import { body, json, required, slug, text, validateSource } from "./common.ts";
import { openLibrary, type PrivateHandler } from "./handler.ts";

export const updateBookCover: PrivateHandler = async (request, _env, session) => {
  const url = new URL(request.url);
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    UpdateBookCoverBody,
    await body(request),
    () => new HttpError(400, "表紙の画像データを確認してください"),
  );
  let bytes: Uint8Array;
  try {
    bytes = decodeCover(data.image);
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : "表紙の画像データを確認してください",
    );
  }
  await library.updateCover(snapshot, slug(url.searchParams.get("book")), bytes, data.original);
  return text("表紙を保存しました");
};

export const uploadImage: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    UploadImageBody,
    await body(request),
    () => new HttpError(400, "画像のデータを確認してください"),
  );
  let image: ReturnType<typeof decodeImage>;
  try {
    image = decodeImage(data.image);
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? error.message : "画像のデータを確認してください",
    );
  }
  return text(await library.addImage(snapshot, data.name, image.bytes, image.extension));
};

export const putSource: PrivateHandler = async (request, _env, session) => {
  const url = new URL(request.url);
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    WriteSourceBody,
    await body(request, maxSourceBody),
    () => new HttpError(400, "本文と保存前の原稿が必要です"),
  );
  const id = url.searchParams.get("id") ?? "";
  validateSource(id, data.source);
  await library.commit(
    snapshot,
    [{ path: id, source: data.source, original: data.original }],
    "studio: update " + id,
  );
  return text("GitHubに保存しました");
};

export const deleteChapter: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    DeleteChapterBody,
    await body(request),
    () => new HttpError(400, "本・章のIDと削除前の原稿が必要です"),
  );
  const book = slug(data.slug);
  const chapter = data.chapter;
  if (!chapterFileStem.test(chapter)) throw new HttpError(400, "章のIDが正しくありません");
  const configId = "books/" + book + "/config.yaml";
  const original = await library.read(snapshot, configId);
  validateSource(configId, original);
  const config = configAfterChapterDeletion(original, chapter);
  await library.commit(
    snapshot,
    [
      { path: "books/" + book + "/" + chapter + ".md", source: null, original: data.original },
      ...(config === null ? [] : [{ path: configId, source: config, original }]),
    ],
    "studio: delete chapter " + chapter,
  );
  return text("章を削除しました");
};

export const renameChapter: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    RenameChapterBody,
    await body(request),
    () => new HttpError(400, "本・変更前と変更後の章のIDが必要です"),
  );
  const book = slug(data.slug);
  if (!chapterFileStem.test(data.chapter)) throw new HttpError(400, "章のIDが正しくありません");
  const configId = "books/" + book + "/config.yaml";
  const original = await library.read(snapshot, configId);
  validateSource(configId, original);
  const plan = (() => {
    try {
      return planChapterRename(
        "books/" + book + "/",
        original,
        library.files(snapshot),
        data.chapter,
        data.to,
      );
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new HttpError(error instanceof ChapterConflictError ? 409 : 400, error.message);
    }
  })();
  const chapter = await library.read(snapshot, plan.from);
  await library.commit(
    snapshot,
    [
      { path: plan.from, source: null, original: chapter },
      { path: plan.to, source: chapter, original: null },
      ...(plan.config === null ? [] : [{ path: configId, source: plan.config, original }]),
    ],
    "studio: rename chapter " + data.chapter + " to " + data.to,
  );
  return json({ id: plan.to });
};

export const renameBook: PrivateHandler = async (request, _env, session) => {
  const { library, snapshot } = await openLibrary(session);
  const data = decode(
    RenameBookBody,
    await body(request),
    () => new HttpError(400, "変更前と変更後の本のIDが必要です"),
  );
  const from = slug(data.from);
  const to = slug(data.to);
  await library.renameBook(snapshot, from, to);
  return text("本のIDを変更しました");
};

export const createEntry: PrivateHandler = async (request, _env, session) => {
  const url = new URL(request.url);
  const { library, snapshot } = await openLibrary(session);
  const raw = await body(request);
  const data =
    url.pathname === "/api/books"
      ? decode(CreateBookBody, raw, () => new HttpError(400, "本のIDとタイトルが必要です"))
      : decode(CreateChapterBody, raw, () => new HttpError(400, "本・章のIDとタイトルが必要です"));
  const book = slug(data.slug);
  const title = required(data.title, "タイトル");
  const dir = "books/" + book + "/";
  const configId = dir + "config.yaml";
  if (!("chapter" in data)) {
    await library.commit(
      snapshot,
      [
        {
          path: configId,
          source: stringify({
            title,
            summary: "",
            topics: [],
            published: false,
            price: 0,
            chapters: [],
          }),
          original: null,
        },
      ],
      "studio: create book " + book,
    );
    return text("本を作成しました");
  }
  const chapter = required(data.chapter, "章のID");
  const original = await library.read(snapshot, configId);
  validateSource(configId, original);
  const files = library.files(snapshot);
  const { id, config } = (() => {
    try {
      return planChapterCreation(dir, original, files, chapter);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new HttpError(error instanceof ChapterConflictError ? 409 : 400, error.message);
    }
  })();
  await library.commit(
    snapshot,
    [
      { path: id, source: "---\n" + stringify({ title }) + "---\n\n", original: null },
      ...(config === null ? [] : [{ path: configId, source: config, original }]),
    ],
    "studio: add chapter " + chapter,
  );
  return json({ id });
};
