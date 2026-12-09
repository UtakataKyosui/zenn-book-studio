import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  GenerateWritingSuggestionBody,
  UpdateWritingKeyBody,
  ListRepositoriesQueryParams,
  GetOriginBranchQueryParams,
  ListBranchesQueryParams,
  UpdateBookCoverBody,
  UploadImageBody,
  RenameBookBody,
  RenameChapterBody,
  SelectRepositoryBody,
  WriteSourceBody,
} from "../shared/api.zod.ts";
import { articleTitles } from "../shared/article-titles.ts";
import { bookTitles } from "../shared/book-titles.ts";
import { orderLibraryFiles } from "../shared/book-chapters.ts";
import { memoRead } from "../shared/memo-read.ts";
import { libraryMetadata } from "../shared/publication-status.ts";
import { maxLintManifestBytes, repositoryLint } from "../shared/repository-lint.ts";
import { decodeCover, maxCoverBytes, validateCover } from "../shared/book-cover.ts";
import { decodeImage } from "../shared/image-upload.ts";
import { styleGuideStatus } from "../shared/style-guide.ts";
import { originBranch, originBranchId } from "../shared/origin-branch.ts";
import { decode } from "../shared/validate.ts";
import { writingProvider } from "../shared/writing-assist.ts";
import { writingProgressType } from "../shared/writing-progress.ts";
import { streamWritingSuggestion } from "../server/writing-progress.ts";
import { createAI, type CloudflareLanguageModelId } from "agents/models/ai-sdk";
import { readWritingKey, writeWritingKey } from "./writing-keys.ts";
import {
  cloudflareLoginConfigured,
  cloudflareRoute,
  readCloudflareLogin,
} from "./cloudflare-auth.ts";
import {
  generateWritingReview,
  generateWritingSuggestion,
  invalidWritingRequest,
  WritingGenerationError,
  type WorkersAiModel,
} from "../server/generate-writing.ts";
import { isAppRoutePath } from "../shared/app-route.ts";
import { repositoryChoices } from "../shared/repositories.ts";
import {
  branchPage,
  newBranchRule,
  validBranch,
  validNewBranch,
  validRepository,
} from "../shared/repository-branches.ts";
import {
  ChapterConflictError,
  chapterFileStem,
  configAfterChapterDeletion,
  coverFilenames,
  hasJpegSignature,
  orderedBookChapters,
  parseBookConfig,
  parseDocument,
  planChapterCreation,
  planChapterRename,
  stringify,
  validateSource as validateManuscriptSource,
  type CoverFilename,
} from "@utakatakyosui/zenn-book-core/config";
import { browserBook } from "@utakatakyosui/zenn-book-core/browser";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import {
  authRoute,
  readSession,
  refreshSession,
  sessionCookie,
  writeSession,
  type CloudEnv,
  type Session,
} from "./auth.ts";
import { appOriginResponse } from "./app-origin.ts";
import { installationRepositories, installUrl } from "./github-app.ts";
import { logWorkerError } from "./observability.ts";
import { rateLimitApi } from "./rate-limit.ts";
import {
  GithubLibrary,
  HttpError,
  imagePath,
  manuscriptPath,
  printPresetsPath,
  readStyleGuide,
  slugPattern,
  type Snapshot,
} from "./github.ts";
import { withOgp } from "./ogp.ts";
import { applySecurityHeaders, cspMode } from "./security-headers.ts";

export { GithubTokenRefresh } from "./auth.ts";

const maxBody = 8 * 1024 * 1024;

function text(body: string, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
function json(body: unknown) {
  return Response.json(body);
}
function required(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, label + "が必要です");
  return value;
}
function slug(value: unknown) {
  const s = required(value, "ID");
  if (!slugPattern.test(s)) throw new HttpError(400, "IDが正しくありません");
  return s;
}
async function body(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "JSONが必要です");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      throw new HttpError(413, "原稿が大きすぎます");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "JSONの形式が正しくありません");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new HttpError(400, "JSONオブジェクトが必要です");
  return data as Record<string, unknown>;
}

function validateSource(id: string, source: string) {
  try {
    validateManuscriptSource(id, source);
  } catch {
    throw new HttpError(
      400,
      `${id}の設定が正しくありません。config.yamlのtitle・chapters、print.yamlの判型・文字列設定を確認してください`,
    );
  }
}

async function bookSnapshot(request: Request, library: GithubLibrary, snapshot: Snapshot) {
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
    images[shadow] = btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(""));
  }
  return json({ source: document.source, images });
}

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

async function previewSource(request: Request, library: GithubLibrary, snapshot: Snapshot) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!manuscriptPath.test(id)) throw new HttpError(400, "プレビューするMarkdownを選んでください");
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
  if (!session) return text("GitHubにログインしてください", 401);
  const fresh = await refreshSession(session, env);
  if (!fresh) return text("GitHubの認証が切れています。再ログインしてください", 401);
  const response = await privateApi(request, env, fresh.session).catch(fail);
  if (
    !fresh.cookie ||
    response.headers.getSetCookie().some((value) => value.startsWith(sessionCookie + "="))
  )
    return response;
  const renewed = new Response(response.body, response);
  renewed.headers.append("Set-Cookie", fresh.cookie);
  return renewed;
}

const repositoryPageSize = 100;

async function privateApi(request: Request, env: CloudEnv, session: Session) {
  const url = new URL(request.url);
  if (url.pathname === "/api/repositories" && request.method === "GET") {
    const { page } = decode(
      ListRepositoriesQueryParams,
      Object.fromEntries(url.searchParams),
      () => new HttpError(400, "ページ番号が正しくありません"),
    );
    const choices = repositoryChoices(await installationRepositories(session.token));
    const start = (page - 1) * repositoryPageSize;
    return json({
      repositories: choices.slice(start, start + repositoryPageSize),
      nextPage: choices.length > start + repositoryPageSize ? page + 1 : null,
      installUrl: installUrl(env),
    });
  }
  if (url.pathname === "/api/branches" && request.method === "GET") {
    const { repo, page } = decode(
      ListBranchesQueryParams,
      Object.fromEntries(url.searchParams),
      () => new HttpError(400, "リポジトリとページ番号を確認してください"),
    );
    if (!validRepository(repo)) throw new HttpError(400, "owner/repo形式で指定してください");
    const raw = await new GithubLibrary(session.token, repo, "").api<unknown>(
      `/branches?per_page=100&page=${page}`,
    );
    try {
      return json(branchPage(raw, page));
    } catch {
      throw new HttpError(502, "GitHubのブランチ一覧の形式が正しくありません");
    }
  }
  if (url.pathname === "/api/repository" && request.method === "PUT") {
    const data = decode(
      SelectRepositoryBody,
      await body(request),
      () => new HttpError(400, "リポジトリが必要です"),
    );
    const repo = required(data.repo, "リポジトリ");
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo))
      throw new HttpError(400, "owner/repo形式で指定してください");
    const installed = await installationRepositories(session.token);
    if (!installed.some((item) => item.full_name.toLowerCase() === repo.toLowerCase()))
      throw new HttpError(
        403,
        "GitHub Appをインストールしたリポジトリを指定してください。インストール先のリポジトリはGitHubのInstalled GitHub Appsで変更できます",
      );
    const info = await new GithubLibrary(session.token, repo, "").api<{
      default_branch: string;
      permissions?: { push?: boolean };
    }>("");
    if (!info.permissions?.push)
      throw new HttpError(403, "書き込み権限のあるリポジトリを指定してください");
    const branch = data.branch?.trim() || info.default_branch;
    if (!validBranch(branch)) throw new HttpError(400, "ブランチ名を確認してください");
    if (data.create)
      await createBranch(session.token, repo, branch, data.base?.trim() || info.default_branch);
    await new GithubLibrary(session.token, repo, branch).snapshot();
    return new Response("リポジトリを開きました", {
      headers: { "Set-Cookie": await writeSession({ ...session, repo, branch }, env) },
    });
  }
  if (url.pathname === "/api/writing-keys") {
    if (!session.userId)
      throw new HttpError(409, "API キーを保存するには GitHub に再ログインしてください");
    if (request.method === "GET") {
      const [anthropic, openai] = await Promise.all([
        readWritingKey(request, env, session, "anthropic"),
        readWritingKey(request, env, session, "openai"),
      ]);
      const login = cloudflareLoginConfigured(env)
        ? await readCloudflareLogin(request, env, session)
        : undefined;
      return json({
        anthropic: !!anthropic,
        openai: !!openai,
        ...(login !== undefined && {
          cloudflareLogin: true,
          workersAi: !!login,
          ...(login && { cloudflareAccountId: login.accountId }),
        }),
      });
    }
    if (request.method === "PUT") {
      const { provider, apiKey } = decode(
        UpdateWritingKeyBody,
        await body(request),
        () => new HttpError(400, invalidWritingRequest),
      );
      return new Response(null, {
        status: 204,
        headers: { "Set-Cookie": await writeWritingKey(env, session.userId, provider, apiKey) },
      });
    }
    return text("Method not allowed", 405);
  }
  if (!session.repo || !session.branch) throw new HttpError(409, "原稿リポジトリを開いてください");
  if (url.pathname === "/api/origin-branch" && request.method === "GET") {
    const { id } = decode(
      GetOriginBranchQueryParams,
      Object.fromEntries(url.searchParams),
      () => new HttpError(400, "原稿のパスが正しくありません"),
    );
    if (!originBranchId.test(id)) throw new HttpError(400, "原稿のパスが正しくありません");
    const library = new GithubLibrary(session.token, session.repo, session.branch);
    return json({ branch: await originBranch((path) => library.api(path), session.branch, id) });
  }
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
  if (request.method === "GET") {
    if (url.pathname === "/api/library") {
      const manifest = snapshot.entries.find(
        (entry) =>
          entry.path === "package.json" && entry.type === "blob" && entry.mode === "100644",
      );
      const lint =
        manifest && (manifest.size ?? 0) <= maxLintManifestBytes
          ? repositoryLint(new TextDecoder().decode(await library.blob(snapshot, "package.json")))
          : repositoryLint(null);
      const files = library.files(snapshot);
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
    if (url.pathname === "/api/source")
      return text(await library.read(snapshot, url.searchParams.get("id") ?? ""));
    if (url.pathname === "/api/style-guide")
      return json(styleGuideStatus(await readStyleGuide(library, snapshot)));
    if (url.pathname === "/api/book-snapshot") return bookSnapshot(request, library, snapshot);
    if (url.pathname === "/api/preview") return previewSource(request, library, snapshot);
    if (url.pathname.startsWith("/images/") || url.pathname.startsWith("/manuscripts/")) {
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
    }
  }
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

const refPath = (branch: string) =>
  "/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/");

/** Creates `branch` on GitHub from the tip of `base`, refusing names outside the convention. */
async function createBranch(token: string, repo: string, branch: string, base: string) {
  if (!validNewBranch(branch)) throw new HttpError(400, newBranchRule);
  if (!validBranch(base)) throw new HttpError(400, "作成元のブランチ名を確認してください");
  const github = new GithubLibrary(token, repo, "");
  const exists = await github.api(refPath(branch)).then(
    () => true,
    (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return false;
      throw error;
    },
  );
  if (exists) throw new HttpError(409, "同じ名前のブランチがあります。別の名前にしてください");
  const from = await github.api<{ object: { sha: string } }>(refPath(base));
  await github.api("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: from.object.sha });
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
