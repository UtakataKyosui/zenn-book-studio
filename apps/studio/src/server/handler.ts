import { researchLinks } from "@utakatakyosui/zenn-manuscript/links-node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { renderBookPdf, type Library } from "@utakatakyosui/zenn-book-core";
import type { LocalWorkspace } from "./workspace.ts";
import { maxBody, maxSourceBody } from "../shared/body-limits.ts";
import { workspaceChanged, workspaceHeader, workspaceId } from "../shared/workspace.ts";
import { readAsset } from "./assets.ts";
import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  GenerateWritingSuggestionBody,
  ListRepositoriesQueryParams,
  GetOriginBranchQueryParams,
  GetPublishedDateQueryParams,
  SelectCloudflareAccountBody,
  StartCloudflareLoginBody,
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
import { readRepositoryLint } from "./repository-lint-file.ts";
import { bookCovers, writeBookCover } from "./book-cover-file.ts";
import { decodeCover } from "../shared/book-cover.ts";
import { decodeImage } from "../shared/image-upload.ts";
import { writeImage } from "./image-file.ts";
import { styleGuideStatus } from "../shared/style-guide.ts";
import { decode } from "../shared/validate.ts";
import { writingProvider } from "../shared/writing-assist.ts";
import { writingProgressType } from "../shared/writing-progress.ts";
import { readStyleGuide } from "./style-guide-file.ts";
import { streamWritingSuggestion } from "./writing-progress.ts";
import { oauthWorkersAi, restWorkersAi } from "./workers-ai-rest.ts";
import {
  CloudflareLoginError,
  createCloudflareOAuth,
  type CloudflareOAuth,
} from "./cloudflare-oauth.ts";
import {
  generateWritingReview,
  generateWritingSuggestion,
  invalidWritingRequest,
  WritingGenerationError,
} from "./generate-writing.ts";

export interface StudioHandlerOptions {
  library: Library;
  workspace?: LocalWorkspace;
  /** The only origin allowed to call the API, e.g. http://127.0.0.1:4310 */
  origin: string;
  /** Base URL of the zenn-cli preview server shown in the preview pane. */
  zennUrl: string;
  /** Font directories searched in addition to the system fonts. */
  fontPaths?: string[];
  /** Sign in with Cloudflare for Workers AI. Defaults to one configured from the environment. */
  cloudflareOAuth?: CloudflareOAuth;
}

const manualCredentialsMessage = "Cloudflare のアカウント ID と API トークンを入力してください";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** What the writer sees when Cloudflare sends the browser back and the sign-in cannot finish. */
const loginFailedPage = (message: string) =>
  `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Cloudflare にログインできませんでした</title><body style="font:16px/1.8 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">Cloudflare にログインできませんでした</h1><p>${escapeHtml(message)}</p><p><a href="/">Studio に戻る</a></p></body></html>`;

export function send(res: ServerResponse, type: string, data: string | Uint8Array, status = 200) {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}

async function readJson(
  req: IncomingMessage,
  limit: number,
): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString());
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("JSONオブジェクトを送信してください");
  return data;
}

/**
 * Serves the studio API, the editor's vendor files and manuscript images.
 * Resolves to false for any other path so the caller can serve the client app.
 */
export function createStudioHandler({
  library: initialLibrary,
  workspace,
  origin,
  zennUrl,
  fontPaths,
  cloudflareOAuth: oauth = createCloudflareOAuth(),
}: StudioHandlerOptions) {
  const host = new URL(origin).host;
  // Cloudflare redirects the browser here, to whichever port this server listens on.
  const redirectUri = origin + "/callback";
  let writing = false;
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    try {
      if (req.headers.host !== host) {
        send(res, "text/plain", "Invalid host", 403);
        return true;
      }
      const url = new URL(req.url ?? "/", origin);
      const library = workspace?.library ?? initialLibrary;
      // Check the same workspace we captured above, before reading the body can yield.
      const expected = req.headers[workspaceHeader];
      if (expected !== undefined && (!workspace || expected !== workspaceId(workspace.session()))) {
        send(res, "text/plain; charset=utf-8", workspaceChanged, 409);
        return true;
      }
      const id = url.searchParams.get("id") ?? "";
      if (req.method === "GET" || req.method === "HEAD") {
        // A top-level navigation from Cloudflare has no Origin; the state it carries ties it to a sign-in this server started.
        if (
          req.method === "GET" &&
          (url.pathname === "/callback" || url.pathname === "/api/cloudflare/callback")
        ) {
          try {
            const returnTo = await oauth.callback({
              code: url.searchParams.get("code"),
              state: url.searchParams.get("state"),
              error: url.searchParams.get("error"),
            });
            res.writeHead(302, { Location: returnTo, "Cache-Control": "no-store" });
            res.end();
          } catch (error) {
            send(
              res,
              "text/html; charset=utf-8",
              loginFailedPage(
                error instanceof CloudflareLoginError
                  ? error.message
                  : "Cloudflare にログインできませんでした。もう一度お試しください",
              ),
              error instanceof CloudflareLoginError ? error.status : 500,
            );
          }
          return true;
        }
        if (url.pathname === "/api/cloudflare/status") {
          send(res, "application/json", JSON.stringify(oauth.status()));
          return true;
        }
        if (workspace && url.pathname === "/api/session") {
          send(res, "application/json", JSON.stringify(workspace.session()));
          return true;
        }
        if (workspace && url.pathname === "/api/repositories") {
          const { page } = decode(
            ListRepositoriesQueryParams,
            Object.fromEntries(url.searchParams),
            () => Error("ページ番号が正しくありません"),
          );
          send(res, "application/json", JSON.stringify(await workspace.repositories(page)));
          return true;
        }
        if (workspace && url.pathname === "/api/branches") {
          const { repo, page } = decode(
            ListBranchesQueryParams,
            Object.fromEntries(url.searchParams),
            () => Error("リポジトリとページ番号を確認してください"),
          );
          send(res, "application/json", JSON.stringify(await workspace.branches(repo, page)));
          return true;
        }
        if (workspace && url.pathname === "/api/origin-branch") {
          const { id: entry } = decode(
            GetOriginBranchQueryParams,
            Object.fromEntries(url.searchParams),
            () => Error("原稿のパスが正しくありません"),
          );
          send(
            res,
            "application/json",
            JSON.stringify({ branch: await workspace.originBranch(entry) }),
          );
          return true;
        }
        if (workspace && url.pathname === "/api/published-date") {
          const { id: entry } = decode(
            GetPublishedDateQueryParams,
            Object.fromEntries(url.searchParams),
            () => Error("原稿のパスが正しくありません"),
          );
          send(
            res,
            "application/json",
            JSON.stringify({ date: await workspace.publishedDate(entry) }),
          );
          return true;
        }
        const asset = readAsset(decodeURIComponent(url.pathname), library.root);
        if (asset) {
          send(res, asset.type, asset.data);
          return true;
        }
        if (
          ["/images/", "/manuscripts/", "/vendor/vditor/dist/"].some((prefix) =>
            url.pathname.startsWith(prefix),
          )
        ) {
          send(res, "text/plain", "ファイルが見つかりません", 404);
          return true;
        }
        if (url.pathname === "/api/library") {
          const files = library.list();
          const read = memoRead((id) => library.read(id));
          send(
            res,
            "application/json",
            JSON.stringify({
              files: await orderLibraryFiles(files, read),
              bookTitles: await bookTitles(files, read),
              articleTitles: await articleTitles(files, read),
              ...(await libraryMetadata(files, read)),
              lint: readRepositoryLint(library.root),
              bookCovers: bookCovers(library.root, files),
              bookJpegCovers: bookCovers(library.root, files, "cover.jpeg"),
              zenn: zennUrl,
            }),
          );
          return true;
        }
        if (url.pathname === "/api/style-guide") {
          send(
            res,
            "application/json",
            JSON.stringify(styleGuideStatus(readStyleGuide(library.root))),
          );
          return true;
        }
        if (url.pathname === "/api/source") {
          send(res, "text/plain; charset=utf-8", library.read(id));
          return true;
        }
        if (url.pathname === "/api/book.pdf") {
          send(
            res,
            "application/pdf",
            Buffer.from(
              await renderBookPdf(library, url.searchParams.get("book") ?? "", {
                printSource: url.searchParams.get("print") ?? undefined,
                preview: url.searchParams.get("preview") === "1",
                fontPaths,
              }),
            ),
          );
          return true;
        }
      }
      const mutation =
        (req.method === "PUT" &&
          [
            "/api/source",
            "/api/book-cover",
            "/api/image",
            ...(workspace ? ["/api/repository"] : []),
          ].includes(url.pathname)) ||
        (req.method === "POST" &&
          [
            "/api/books",
            "/api/books/rename",
            "/api/chapters",
            "/api/chapters/delete",
            "/api/chapters/rename",
            "/api/writing-assist",
            "/api/cloudflare/login",
            "/api/cloudflare/account",
            "/api/cloudflare/logout",
          ].includes(url.pathname));
      if (mutation) {
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") {
          send(res, "text/plain", "Forbidden", 403);
          return true;
        }
        const data = await readJson(req, url.pathname === "/api/source" ? maxSourceBody : maxBody);
        if (!data) {
          send(res, "text/plain; charset=utf-8", "原稿が大きすぎます", 413);
          return true;
        }
        if (url.pathname === "/api/cloudflare/login") {
          const { returnTo } = decode(StartCloudflareLoginBody, data, () =>
            Error("戻り先を確認してください"),
          );
          send(
            res,
            "application/json",
            JSON.stringify({ url: oauth.start(redirectUri, returnTo) }),
          );
          return true;
        }
        if (url.pathname === "/api/cloudflare/account") {
          const { accountId } = decode(SelectCloudflareAccountBody, data, () =>
            Error("アカウントを選択してください"),
          );
          oauth.selectAccount(accountId);
          send(res, "text/plain; charset=utf-8", "", 204);
          return true;
        }
        if (url.pathname === "/api/cloudflare/logout") {
          await oauth.logout();
          send(res, "text/plain; charset=utf-8", "", 204);
          return true;
        }
        if (url.pathname === "/api/book-cover") {
          const { image, original } = decode(UpdateBookCoverBody, data, () =>
            Error("表紙の画像データを確認してください"),
          );
          writeBookCover(
            library.root,
            url.searchParams.get("book") ?? "",
            decodeCover(image),
            original,
          );
          send(res, "text/plain; charset=utf-8", "表紙を保存しました");
          return true;
        }
        if (url.pathname === "/api/image") {
          const { name, image } = decode(UploadImageBody, data, () =>
            Error("画像のデータを確認してください"),
          );
          const { bytes, extension } = decodeImage(image);
          send(res, "text/plain; charset=utf-8", writeImage(library.root, name, bytes, extension));
          return true;
        }
        if (url.pathname === "/api/writing-assist") {
          const input = decode(GenerateWritingSuggestionBody, data, () =>
            Error(invalidWritingRequest),
          );
          const cloudflare = writingProvider(input.model) === "workers-ai";
          // Credentials in the request win; without any, Workers AI runs as the writer signed in with Cloudflare.
          const manual = !!input.apiKey && !!input.accountId;
          if (cloudflare) {
            if (!manual && (input.apiKey || input.accountId)) throw Error(manualCredentialsMessage);
            if (!manual && !oauth.signedIn) {
              if (!oauth.configured) throw Error(manualCredentialsMessage);
              throw new CloudflareLoginError(
                "Cloudflare にログインするか、アカウント ID と API トークンを入力してください",
                401,
              );
            }
          } else if (!input.apiKey) throw Error("選んだ提供元の API キーを入力してください");
          // Awaited before the busy check, so nothing runs between the check and `writing = true`.
          const workersAi = !cloudflare
            ? undefined
            : manual
              ? await restWorkersAi(input.accountId!, input.apiKey!)
              : await oauthWorkersAi(oauth);
          if (writing) {
            send(res, "text/plain; charset=utf-8", "別の提案を生成中です", 409);
            return true;
          }
          const request = {
            ...input,
            apiKey: input.apiKey,
            workersAi,
            resolveLinks: researchLinks,
            styleRules: input.styleGuide ? readStyleGuide(library.root)?.text : undefined,
          };
          const controller = new AbortController();
          const disconnect = () => controller.abort();
          res.once("close", disconnect);
          writing = true;
          try {
            if (input.task === "rewrite" && req.headers.accept === writingProgressType) {
              const stream = streamWritingSuggestion(request, controller.signal);
              res.writeHead(200, Object.fromEntries(stream.headers));
              await pipeline(stream.body!, res);
              return true;
            }
            const suggestion =
              input.task === "review" && req.headers.accept?.includes("application/json")
                ? await generateWritingReview({ ...request, task: "review" }, controller.signal)
                : await generateWritingSuggestion(request, controller.signal);
            if (!res.destroyed) {
              if (typeof suggestion === "string")
                send(res, "text/plain; charset=utf-8", suggestion);
              else send(res, "application/json", JSON.stringify(suggestion));
            }
          } catch (error) {
            if (!res.destroyed) throw error;
          } finally {
            writing = false;
            res.off("close", disconnect);
          }
          return true;
        }
        if (workspace && url.pathname === "/api/repository") {
          const { repo, branch, create, base } = decode(SelectRepositoryBody, data, () =>
            Error("リポジトリを選択してください"),
          );
          await workspace.select(repo, branch, create ? { base } : undefined);
          send(res, "text/plain; charset=utf-8", "リポジトリを開きました");
          return true;
        }
        if (url.pathname === "/api/books") {
          const { slug, title } = decode(CreateBookBody, data, () =>
            Error("本のIDとタイトルが必要です"),
          );
          library.createBook(slug, title);
        } else if (url.pathname === "/api/books/rename") {
          const { from, to } = decode(RenameBookBody, data, () =>
            Error("変更前と変更後の本のIDが必要です"),
          );
          library.renameBook(from, to);
          send(res, "text/plain; charset=utf-8", "本のIDを変更しました");
          return true;
        } else if (url.pathname === "/api/chapters/rename") {
          const { slug, chapter, to } = decode(RenameChapterBody, data, () =>
            Error("本・変更前と変更後の章のIDが必要です"),
          );
          send(
            res,
            "application/json",
            JSON.stringify({ id: library.renameChapter(slug, chapter, to) }),
          );
          return true;
        } else if (url.pathname === "/api/chapters/delete") {
          const { slug, chapter, original } = decode(DeleteChapterBody, data, () =>
            Error("本・章のIDと削除前の原稿が必要です"),
          );
          library.deleteChapter(slug, chapter, original);
          send(res, "text/plain; charset=utf-8", "章を削除しました");
          return true;
        } else if (url.pathname === "/api/chapters") {
          const { slug, chapter, title } = decode(CreateChapterBody, data, () =>
            Error("本・章のIDとタイトルが必要です"),
          );
          send(
            res,
            "application/json",
            JSON.stringify({ id: library.createChapter(slug, chapter, title) }),
          );
          return true;
        } else {
          const { source, original } = decode(WriteSourceBody, data, () =>
            Error("本文と保存前の原稿が必要です"),
          );
          library.save(id, source, original);
        }
        send(res, "text/plain; charset=utf-8", "保存しました");
        return true;
      }
      if (url.pathname.startsWith("/api/")) {
        send(res, "text/plain", "Not found", 404);
        return true;
      }
      return false;
    } catch (error) {
      send(
        res,
        "text/plain; charset=utf-8",
        error instanceof Error ? error.message : "リクエストを処理できませんでした",
        error instanceof WritingGenerationError || error instanceof CloudflareLoginError
          ? error.status
          : 400,
      );
      return true;
    }
  };
}
