import { githubJson, githubErrorResponse } from "./github-request.ts";
import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  GenerateWritingSuggestionBody,
  UpdateWritingKeyBody,
  ListRepositoriesQueryParams,
  RenameBookBody,
  SelectRepositoryBody,
  WriteSourceBody,
} from "../shared/api.zod.ts";
import { articleTitles } from "../shared/article-titles.ts";
import { bookTitles } from "../shared/book-titles.ts";
import { memoRead } from "../shared/memo-read.ts";
import { libraryMetadata } from "../shared/publication-status.ts";
import { maxLintManifestBytes, repositoryLint } from "../shared/repository-lint.ts";
import {
  maxStyleGuideBytes,
  styleGuide,
  styleGuideLink,
  styleGuidePath,
  styleGuideStatus,
  styleGuideTooLarge,
} from "../shared/style-guide.ts";
import { decode } from "../shared/validate.ts";
import { writingProvider } from "../shared/writing-assist.ts";
import { writingProgressType } from "../shared/writing-progress.ts";
import { streamWritingSuggestion } from "../server/writing-progress.ts";
import { readWritingKey, writeWritingKey } from "./writing-keys.ts";
import {
  generateWritingReview,
  generateWritingSuggestion,
  invalidWritingRequest,
  WritingGenerationError,
} from "../server/generate-writing.ts";
import { repositoryChoices, type GithubRepositoryInfo } from "../shared/repositories.ts";
import {
  parseDocument,
  stringify,
  validateSource as validateManuscriptSource,
} from "@utakatakyosui/zenn-book-core/config";
import { browserBook } from "@utakatakyosui/zenn-book-core/browser";
import { authRoute, readSession, writeSession, type CloudEnv, type Session } from "./auth.ts";
import {
  GithubLibrary,
  HttpError,
  imagePath,
  manuscriptPath,
  slugPattern,
  type Snapshot,
} from "./github.ts";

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
  const configId = `books/${book}/config.yaml`;
  if (files[configId] === undefined)
    throw new HttpError(400, "本のconfig.yamlが見つかりません。原稿リポジトリを確認してください");
  validateSource(configId, files[configId]);
  const printId = `books/${book}/print.yaml`;
  if (files[printId] !== undefined) validateSource(printId, files[printId]);
  const document = browserBook(files, book);
  const images: Record<string, string> = {};
  for (const [path, shadow] of Object.entries(document.images)) {
    const bytes = await library.blob(snapshot, path);
    size += bytes.length * 1.4;
    if (size > maxBody / 2) throw new HttpError(413, "画像を含む本が大きすぎます");
    images[shadow] = btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(""));
  }
  return json({ source: document.source, images });
}

async function previewSource(request: Request, library: GithubLibrary, snapshot: Snapshot) {
  let id = new URL(request.url).searchParams.get("id") ?? "";
  if (!manuscriptPath.test(id)) throw new HttpError(400, "プレビューするMarkdownを選んでください");
  if (id.endsWith(".yaml")) {
    const configId = "books/" + id.split("/")[1] + "/config.yaml";
    const source = await library.read(snapshot, configId);
    validateSource(configId, source);
    const chapter = (parseDocument(source).toJS() as { chapters: string[] }).chapters[0];
    if (!chapter) throw new HttpError(400, "本に章を追加してからプレビューしてください");
    id = "books/" + id.split("/")[1] + "/" + chapter + ".md";
  }
  return json({ id, source: await library.read(snapshot, id) });
}
/** Reads the style guide from the snapshot's tree, so a missing file is not confused with a missing branch. */
async function readStyleGuide(library: GithubLibrary, snapshot: Snapshot) {
  const entry = snapshot.entries.find((e) => e.path === styleGuidePath);
  if (!entry || entry.type !== "blob") return null;
  if (entry.mode === "120000") throw new HttpError(400, styleGuideLink);
  if (entry.mode !== "100644") return null;
  if ((entry.size ?? 0) > maxStyleGuideBytes) throw new HttpError(413, styleGuideTooLarge);
  const bytes = await library.blob(snapshot, styleGuidePath);
  try {
    return styleGuide(bytes);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : String(error));
  }
}

async function handle(request: Request, env: CloudEnv): Promise<Response> {
  const url = new URL(request.url);
  if (
    !env.APP_ORIGIN ||
    new URL(env.APP_ORIGIN).origin !== env.APP_ORIGIN ||
    !env.APP_ORIGIN.startsWith("https://")
  )
    return text("APP_ORIGINに公開先のHTTPSオリジンを設定してください", 503);
  // Preview deployment hostnames never share production OAuth credentials or repository access.
  if (url.origin !== env.APP_ORIGIN)
    return text("このホストではオンラインCMSを利用できません", 403);
  if (
    !["GET", "HEAD"].includes(request.method) &&
    (request.headers.get("Origin") !== env.APP_ORIGIN ||
      request.headers.get("Content-Type") !== "application/json") &&
    url.pathname !== "/auth/logout"
  )
    return text("Forbidden", 403);
  const auth = await authRoute(request, env);
  if (auth) return auth;
  const session = await readSession(request, env);
  if (url.pathname === "/api/session")
    return json({
      online: true,
      login: session?.login ?? null,
      repo: session?.repo ?? null,
      branch: session?.branch ?? null,
    });
  const privateRoute =
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/preview/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/manuscripts/");
  if (!privateRoute) return env.ASSETS.fetch(request);
  if (!session) return text("GitHubにログインしてください", 401);
  if (url.pathname === "/api/repositories" && request.method === "GET") {
    const { page } = decode(
      ListRepositoriesQueryParams,
      Object.fromEntries(url.searchParams),
      () => new HttpError(400, "ページ番号が正しくありません"),
    );
    const result = await githubJson(
      `https://api.github.com/user/repos?per_page=100&sort=pushed&page=${page}`,
      {
        headers: {
          Authorization: "Bearer " + session.token,
          Accept: "application/vnd.github+json",
          "User-Agent": "zenn-book-studio",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        redirect: "manual",
      },
    );
    if (result._tag === "Failure") {
      const error = githubErrorResponse(result.failure);
      throw new HttpError(error.status, error.message);
    }
    if (
      !Array.isArray(result.success) ||
      result.success.some((repo) => !repo || typeof repo !== "object")
    )
      throw new HttpError(
        502,
        "GitHubのリポジトリ一覧の形式が正しくありません。再読み込みしてください",
      );
    const repos = result.success as GithubRepositoryInfo[];
    return json({
      repositories: repositoryChoices(repos),
      nextPage: repos.length === 100 ? page + 1 : null,
    });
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
    const info = await new GithubLibrary(session.token, repo, "").api<{
      default_branch: string;
      permissions?: { push?: boolean };
    }>("");
    if (!info.permissions?.push)
      throw new HttpError(403, "書き込み権限のあるリポジトリを指定してください");
    const branch = data.branch?.trim() || info.default_branch;
    if (branch.length > 200 || !/^[a-zA-Z0-9_./-]+$/.test(branch) || branch.includes(".."))
      throw new HttpError(400, "ブランチ名を確認してください");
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
      return json({ anthropic: !!anthropic, openai: !!openai });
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
  if (url.pathname === "/api/writing-assist" && request.method === "POST") {
    const input = decode(
      GenerateWritingSuggestionBody,
      await body(request),
      () => new HttpError(400, invalidWritingRequest),
    );
    const apiKey =
      input.apiKey ?? (await readWritingKey(request, env, session, writingProvider(input.model)));
    if (!apiKey) throw new HttpError(400, "選んだ提供元の API キーを入力してください");
    let styleRules: string | undefined;
    if (input.styleGuide) {
      const library = new GithubLibrary(session.token, session.repo, session.branch);
      styleRules = (await readStyleGuide(library, await library.snapshot()))?.text;
    }
    const writing = { ...input, apiKey, styleRules };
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
      return json({
        files,
        bookTitles: await bookTitles(files, read),
        articleTitles: await articleTitles(files, read),
        ...(await libraryMetadata(files, read)),
        lint,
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
      return new Response(bytes, {
        headers: { "Content-Type": "image/" + (extension === "jpg" ? "jpeg" : extension) },
      });
    }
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
    const chapter = slug(data.chapter);
    const configId = "books/" + book + "/config.yaml";
    const original = await library.read(snapshot, configId);
    validateSource(configId, original);
    const config = parseDocument(original);
    const chapters = (config.toJS() as { chapters: string[] }).chapters;
    config.set(
      "chapters",
      chapters.filter((value) => value !== chapter),
    );
    await library.commit(
      snapshot,
      [
        { path: "books/" + book + "/" + chapter + ".md", source: null, original: data.original },
        { path: configId, source: config.toString(), original },
      ],
      "studio: delete chapter " + chapter,
    );
    return text("章を削除しました");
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
    const configId = "books/" + book + "/config.yaml";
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
    const chapter = slug(data.chapter);
    const original = await library.read(snapshot, configId);
    validateSource(configId, original);
    const config = parseDocument(original);
    const chapters = (config.toJS() as { chapters: string[] }).chapters;
    if (chapters.includes(chapter)) throw new HttpError(409, "同じ章が目次に登録されています");
    config.set("chapters", [...chapters, chapter]);
    const id = "books/" + book + "/" + chapter + ".md";
    await library.commit(
      snapshot,
      [
        { path: id, source: "---\n" + stringify({ title }) + "---\n\n", original: null },
        { path: configId, source: config.toString(), original },
      ],
      "studio: add chapter " + chapter,
    );
    return json({ id });
  }
  return text("Not found", 404);
}

export default {
  async fetch(request: Request, env: CloudEnv) {
    let response: Response;
    try {
      response = await handle(request, env);
    } catch (error) {
      response = text(
        error instanceof HttpError || error instanceof WritingGenerationError
          ? error.message
          : "サーバー内部でエラーが発生しました。時間をおいて再試行してください",
        error instanceof HttpError || error instanceof WritingGenerationError ? error.status : 500,
      );
    }
    const result = new Response(request.method === "HEAD" ? null : response.body, response);
    result.headers.set(
      "Cache-Control",
      new URL(request.url).pathname.startsWith("/vendor/typst/v0.7.0-noto2.003/") && response.ok
        ? "public, max-age=31536000, immutable"
        : (response.headers.get("Cache-Control") ?? "no-store"),
    );
    result.headers.set("X-Content-Type-Options", "nosniff");
    result.headers.set("Referrer-Policy", "same-origin");
    return result;
  },
};
