import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  GenerateWritingSuggestionBody,
  UpdateBookCoverBody,
  UploadImageBody,
  RenameBookBody,
  RenameChapterBody,
  WriteSourceBody,
} from "../shared/api.zod.ts";
import { decodeCover } from "../shared/book-cover.ts";
import { decodeImage } from "../shared/image-upload.ts";
import { decode } from "../shared/validate.ts";
import { writingProvider } from "../shared/writing-assist.ts";
import { writingProgressType } from "../shared/writing-progress.ts";
import { streamWritingSuggestion } from "../server/writing-progress.ts";
import { createAI, type CloudflareLanguageModelId } from "agents/models/ai-sdk";
import { readWritingKey } from "./writing-keys.ts";
import { cloudflareRoute, readCloudflareLogin } from "./cloudflare-auth.ts";
import {
  generateWritingReview,
  generateWritingSuggestion,
  invalidWritingRequest,
  WritingGenerationError,
  type WorkersAiModel,
} from "../server/generate-writing.ts";
import { isAppRoutePath } from "../shared/app-route.ts";
import {
  ChapterConflictError,
  chapterFileStem,
  configAfterChapterDeletion,
  planChapterCreation,
  planChapterRename,
  stringify,
} from "@utakatakyosui/zenn-book-core/config";
import { authRoute, readSession, type CloudEnv, type Session } from "./auth.ts";
import { writingKeys } from "./api/account.ts";
import { body, json, required, slug, text, validateSource } from "./api/common.ts";
import { runPrivate } from "./api/private.ts";
import { findPrivateRoute } from "./api/routes.ts";
import { appOriginResponse } from "./app-origin.ts";
import { logWorkerError } from "./observability.ts";
import { rateLimitApi } from "./rate-limit.ts";
import { GithubLibrary, HttpError, readStyleGuide } from "./github.ts";
import { withOgp } from "./ogp.ts";
import { applySecurityHeaders, cspMode } from "./security-headers.ts";

export { GithubTokenRefresh } from "./auth.ts";

/** The pinned Typst assets never change under their versioned path. */
function typstVendorCache(pathname: string, asset: Response) {
  if (!pathname.startsWith("/vendor/typst/v0.7.0-noto2.003/") || !asset.ok) return asset;
  const cached = new Response(asset.body, asset);
  cached.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return cached;
}

/** The checks every request passes, in front of the routes. `response` ends the request here. */
export async function prepare(
  request: Request,
  env: CloudEnv,
): Promise<{ response: Response } | { session: Session | null }> {
  const url = new URL(request.url);
  const foreign = appOriginResponse(request, env);
  if (foreign) return { response: foreign };
  if (
    !["GET", "HEAD"].includes(request.method) &&
    (request.headers.get("Origin") !== env.APP_ORIGIN ||
      request.headers.get("Content-Type") !== "application/json") &&
    url.pathname !== "/auth/logout"
  )
    return { response: text("Forbidden", 403) };
  const auth = await authRoute(request, env);
  if (auth) return { response: auth };
  const session = await readSession(request, env);
  const cloudflare = await cloudflareRoute(request, env, session);
  if (cloudflare) return { response: cloudflare };
  const limited = await rateLimitApi(request, env, {
    user: session && (session.userId ?? session.login),
  });
  if (limited) return { response: limited };
  if (url.pathname === "/api/session")
    return {
      response: json({
        online: true,
        login: session?.login ?? null,
        repo: session?.repo ?? null,
        branch: session?.branch ?? null,
      }),
    };
  return { session };
}

/** Answers what `prepare` let through: the web app's files, or the signed-in user's API. */
export async function route(
  request: Request,
  env: CloudEnv,
  session: Session | null,
  fail: (error: unknown) => Response,
): Promise<Response> {
  const url = new URL(request.url);
  const privateRoute =
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/preview/") ||
    url.pathname === "/images" ||
    url.pathname.startsWith("/images/") ||
    url.pathname === "/manuscripts" ||
    url.pathname.startsWith("/manuscripts/");
  if (!privateRoute) {
    // A screen's address is not a file; the app reads it from the URL once index.html loads.
    const asset = await env.ASSETS.fetch(
      isAppRoutePath(url.pathname) ? new Request(new URL("/", url), request) : request,
    );
    // The SPA fallback can return index.html (200) for an old hashed chunk.
    // Never let the service worker cache that HTML as a JavaScript/CSS asset.
    if (
      url.pathname.startsWith("/assets/") &&
      asset.headers.get("Content-Type")?.startsWith("text/html")
    ) {
      return text("アプリのファイルが更新されました。画面を開き直してください", 404);
    }
    if (url.pathname === "/" || url.pathname === "/index.html")
      return withOgp(asset, env.APP_ORIGIN);
    return typstVendorCache(url.pathname, asset);
  }
  return runPrivate(request, env, session, privateApi, fail);
}

async function privateApi(request: Request, env: CloudEnv, session: Session) {
  const url = new URL(request.url);
  const migrated = findPrivateRoute(request.method, url.pathname);
  if (migrated) return migrated(request, env, session);
  if (url.pathname === "/api/writing-keys") return writingKeys(request, env, session);
  if (!session.repo || !session.branch) throw new HttpError(409, "原稿リポジトリを開いてください");
  if (url.pathname === "/api/writing-assist" && request.method === "POST") {
    const input = decode(
      GenerateWritingSuggestionBody,
      await body(request),
      () => new HttpError(400, invalidWritingRequest),
    );
    const provider = writingProvider(input.model);
    let apiKey: string | undefined;
    let workersAi: WorkersAiModel | undefined;
    if (provider === "workers-ai") {
      // Typed credentials win over the Cloudflare sign-in.
      const typed = input.accountId && input.apiKey ? input : null;
      const login = typed ? null : await readCloudflareLogin(request, env, session);
      if (!typed && !login)
        throw new HttpError(
          400,
          "Cloudflare にログインするか、アカウント ID と API トークンを入力してください",
        );
      // The user's own account pays for the call. The manuscript must not be kept in AI Gateway's request log.
      const ai = createAI({
        accountId: typed?.accountId ?? login!.accountId,
        apiToken: typed?.apiKey ?? login!.accessToken,
        collectLog: false,
      });
      workersAi = (modelId) => ai(modelId as CloudflareLanguageModelId);
    } else {
      apiKey = input.apiKey ?? (await readWritingKey(request, env, session, provider)) ?? undefined;
      if (!apiKey) throw new HttpError(400, "選んだ提供元の API キーを入力してください");
    }
    let styleRules: string | undefined;
    if (input.styleGuide) {
      const library = new GithubLibrary(session.token, session.repo, session.branch);
      styleRules = (await readStyleGuide(library, await library.snapshot()))?.text;
    }
    const writing = { ...input, apiKey, workersAi, styleRules };
    if (input.task === "rewrite" && request.headers.get("Accept") === writingProgressType) {
      return streamWritingSuggestion(writing, request.signal);
    }
    if (input.task === "review" && request.headers.get("Accept")?.includes("application/json")) {
      return json(await generateWritingReview({ ...writing, task: "review" }, request.signal));
    }
    const suggestion = await generateWritingSuggestion(writing, request.signal);
    return typeof suggestion === "string" ? text(suggestion) : json(suggestion);
  }
  return repositoryRoute(request, env, session);
}

async function repositoryRoute(request: Request, env: CloudEnv, session: Session) {
  const url = new URL(request.url);
  const library = new GithubLibrary(session.token, session.repo!, session.branch!);
  const snapshot = await library.snapshot();
  if (url.pathname === "/api/book-cover" && request.method === "PUT") {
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
  }
  if (url.pathname === "/api/image" && request.method === "PUT") {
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
  }
  if (url.pathname === "/api/source" && request.method === "PUT") {
    const data = decode(
      WriteSourceBody,
      await body(request),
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
  }
  if (request.method === "POST" && url.pathname === "/api/chapters/delete") {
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
  }
  if (request.method === "POST" && url.pathname === "/api/chapters/rename") {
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
  }
  if (request.method === "POST" && url.pathname === "/api/books/rename") {
    const data = decode(
      RenameBookBody,
      await body(request),
      () => new HttpError(400, "変更前と変更後の本のIDが必要です"),
    );
    const from = slug(data.from);
    const to = slug(data.to);
    await library.renameBook(snapshot, from, to);
    return text("本のIDを変更しました");
  }
  if (request.method === "POST" && ["/api/books", "/api/chapters"].includes(url.pathname)) {
    const raw = await body(request);
    const data =
      url.pathname === "/api/books"
        ? decode(CreateBookBody, raw, () => new HttpError(400, "本のIDとタイトルが必要です"))
        : decode(
            CreateChapterBody,
            raw,
            () => new HttpError(400, "本・章のIDとタイトルが必要です"),
          );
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
  }
  return text("Not found", 404);
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError || error instanceof WritingGenerationError)
    return text(error.message, error.status);
  return text("サーバー内部でエラーが発生しました。時間をおいて再試行してください", 500);
}

export default {
  async fetch(request: Request, env: CloudEnv) {
    let response: Response;
    let failure: unknown;
    const fail = (error: unknown) => {
      failure = error;
      return errorResponse(error);
    };
    try {
      const prepared = await prepare(request, env);
      response =
        "response" in prepared
          ? prepared.response
          : await route(request, env, prepared.session, fail);
    } catch (error) {
      response = fail(error);
    }
    logWorkerError(request, response.status, failure);
    const result = new Response(request.method === "HEAD" ? null : response.body, response);
    result.headers.set("Cache-Control", response.headers.get("Cache-Control") ?? "no-store");
    applySecurityHeaders(result.headers, cspMode(env.CSP_MODE));
    return result;
  },
};
