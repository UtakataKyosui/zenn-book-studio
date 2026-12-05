import { researchLinks } from "@utakatakyosui/zenn-manuscript/links-node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { renderBookPdf, type Library } from "@utakatakyosui/zenn-book-core";
import type { LocalWorkspace } from "./workspace.ts";
import { readAsset } from "./assets.ts";
import {
  CreateBookBody,
  CreateChapterBody,
  DeleteChapterBody,
  GenerateWritingSuggestionBody,
  ListRepositoriesQueryParams,
  GetOriginBranchQueryParams,
  ListBranchesQueryParams,
  UpdateBookCoverBody,
  RenameBookBody,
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
import { styleGuideStatus } from "../shared/style-guide.ts";
import { decode } from "../shared/validate.ts";
import { writingProvider } from "../shared/writing-assist.ts";
import { writingProgressType } from "../shared/writing-progress.ts";
import { readStyleGuide } from "./style-guide-file.ts";
import { streamWritingSuggestion } from "./writing-progress.ts";
import { restWorkersAi } from "./workers-ai-rest.ts";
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
}

const maxBody = 8 * 1024 * 1024;

export function send(res: ServerResponse, type: string, data: string | Uint8Array, status = 200) {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) return null;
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
}: StudioHandlerOptions) {
  const host = new URL(origin).host;
  let writing = false;
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    try {
      if (req.headers.host !== host) {
        send(res, "text/plain", "Invalid host", 403);
        return true;
      }
      const url = new URL(req.url ?? "/", origin);
      const library = workspace?.library ?? initialLibrary;
      const id = url.searchParams.get("id") ?? "";
      if (req.method === "GET" || req.method === "HEAD") {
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
            Buffer.from(await renderBookPdf(library, url.searchParams.get("book") ?? "")),
          );
          return true;
        }
      }
      const mutation =
        (req.method === "PUT" &&
          ["/api/source", "/api/book-cover", ...(workspace ? ["/api/repository"] : [])].includes(
            url.pathname,
          )) ||
        (req.method === "POST" &&
          [
            "/api/books",
            "/api/books/rename",
            "/api/chapters",
            "/api/chapters/delete",
            "/api/writing-assist",
          ].includes(url.pathname));
      if (mutation) {
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") {
          send(res, "text/plain", "Forbidden", 403);
          return true;
        }
        const data = await readJson(req);
        if (!data) {
          send(res, "text/plain; charset=utf-8", "原稿が大きすぎます", 413);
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
        if (url.pathname === "/api/writing-assist") {
          const input = decode(GenerateWritingSuggestionBody, data, () =>
            Error(invalidWritingRequest),
          );
          const cloudflare = writingProvider(input.model) === "workers-ai";
          if (cloudflare ? !input.apiKey || !input.accountId : !input.apiKey)
            throw Error(
              cloudflare
                ? "Cloudflare のアカウント ID と API トークンを入力してください"
                : "選んだ提供元の API キーを入力してください",
            );
          // Awaited before the busy check, so nothing runs between the check and `writing = true`.
          const workersAi =
            cloudflare && input.accountId && input.apiKey
              ? await restWorkersAi(input.accountId, input.apiKey)
              : undefined;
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
        error instanceof Error ? error.message : String(error),
        error instanceof WritingGenerationError ? error.status : 400,
      );
      return true;
    }
  };
}
