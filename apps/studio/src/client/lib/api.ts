import { Context, Data, Effect } from "effect";
import { workspaceHeader } from "../../shared/workspace.ts";
import type { z } from "zod";
import {
  WritingProgressEvent,
  writingProgressType,
  type WritingStage,
} from "../../shared/writing-progress.ts";
import { WritingComparison, WritingReview } from "../../shared/writing-assist.ts";
import {
  CreateChapterResponse,
  RenameChapterResponse,
  type GenerateWritingSuggestionBody,
  GetBookSnapshotResponse,
  GetCloudflareStatusResponse,
  GetLibraryResponse,
  GetOriginBranchResponse,
  GetPublishedDateResponse,
  GetPreviewResponse,
  GetSessionResponse,
  GetStyleGuideResponse,
  GetWritingKeysResponse,
  ListRepositoriesResponse,
  ListBranchesResponse,
  StartCloudflareLoginResponse,
  type UpdateWritingKeyBody,
} from "../../shared/api.zod.ts";
import { GetUserSettingsResponse, type UserSettings } from "../../shared/user-settings.ts";

export type LibraryIndex = z.output<typeof GetLibraryResponse>;
export type Session = z.output<typeof GetSessionResponse>;
export type RepositoryPage = z.output<typeof ListRepositoriesResponse>;
export type WritingComparison = z.output<typeof WritingComparison>;
export type WritingFinding = z.output<typeof WritingReview>["findings"][number];
export type BookPreview = NonNullable<z.output<typeof GetPreviewResponse>["book"]>;

/** The server rejected the request; `message` is its text/plain body, written for the user. */
export class ApiResponseError extends Data.TaggedError("ApiResponseError")<{
  readonly status: number;
  readonly message: string;
}> {}
export class ApiNetworkError extends Data.TaggedError("ApiNetworkError")<{
  readonly message: string;
}> {}
export class ApiPayloadError extends Data.TaggedError("ApiPayloadError")<{
  readonly message: string;
}> {}
export class PdfError extends Data.TaggedError("PdfError")<{ readonly message: string }> {}

export type ApiFailure = ApiResponseError | ApiNetworkError | ApiPayloadError | PdfError;

const payloadError = () =>
  new ApiPayloadError({
    message: "サーバーからの応答の形式が正しくありません。再読み込みしてください",
  });

const workspace = Context.Reference<string | undefined>("studio/workspace", {
  defaultValue: () => undefined,
});

function request(url: string, init?: RequestInit) {
  return Effect.gen(function* () {
    const expected = yield* workspace;
    const headers = new Headers(init?.headers);
    if (expected !== undefined) headers.set(workspaceHeader, expected);
    const response = yield* Effect.tryPromise({
      try: () => fetch(url, expected === undefined ? init : { ...init, headers }),
      catch: () =>
        new ApiNetworkError({
          message: "サーバーに接続できませんでした。通信状況を確認して再試行してください",
        }),
    });
    if (!response.ok) {
      const message = yield* Effect.tryPromise({ try: () => response.text(), catch: payloadError });
      return yield* Effect.fail(new ApiResponseError({ status: response.status, message }));
    }
    return response;
  });
}

function json<T extends z.ZodType>(schema: T, url: string, init?: RequestInit) {
  return request(url, init).pipe(
    Effect.flatMap((response) =>
      Effect.tryPromise({ try: (): Promise<unknown> => response.json(), catch: payloadError }),
    ),
    Effect.flatMap((data) => {
      const result = schema.safeParse(data);
      return result.success
        ? Effect.succeed(result.data as z.output<T>)
        : Effect.fail(payloadError());
    }),
  );
}

function text(url: string, init?: RequestInit) {
  return request(url, init).pipe(
    Effect.flatMap((response) =>
      // Response.text() strips a leading BOM, which is part of the original used for conflict checks.
      Effect.tryPromise({
        try: async () =>
          new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer()),
        catch: payloadError,
      }),
    ),
  );
}

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const query = (name: string, value: string | number) =>
  "?" + name + "=" + encodeURIComponent(value);

/** Reads a rewrite result, from NDJSON progress events when the server streams them. */
async function readWritingProgress(response: Response, onStage: (stage: WritingStage) => void) {
  const type = response.headers.get("Content-Type")?.split(";")[0];
  if (type === "application/json") return WritingComparison.parse(await response.json());
  if (type !== writingProgressType) return response.text();
  if (!response.body) throw Error("Missing rewrite response");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw Error("Incomplete rewrite response");
      pending += value;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const event = WritingProgressEvent.parse(JSON.parse(line));
        if (event.type === "progress") onStage(event.stage);
        else if (event.type === "result") return event.result;
        else throw new ApiResponseError({ status: response.status, message: event.message });
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const rewriteError = new ApiPayloadError({
  message: "推敲の結果を受信できませんでした。もう一度生成してください",
});

const writingProgress = (
  body: z.input<typeof GenerateWritingSuggestionBody>,
  signal: AbortSignal,
  onStage: (stage: WritingStage) => void,
) =>
  request("/api/writing-assist", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: writingProgressType },
    body: JSON.stringify(body),
    signal,
  }).pipe(
    Effect.flatMap((response) =>
      Effect.tryPromise({
        try: () => readWritingProgress(response, onStage),
        catch: (error) => (error instanceof ApiResponseError ? error : rewriteError),
      }),
    ),
  );

/** Studio API calls as Effects. Responses are validated with schemas generated from openapi.yaml. */
export const apiEffect = {
  writingKeys: () => json(GetWritingKeysResponse, "/api/writing-keys"),
  updateWritingKey: (body: z.input<typeof UpdateWritingKeyBody>) =>
    request("/api/writing-keys", send("PUT", body)).pipe(Effect.asVoid),
  /** The signed-in user's saved settings; `settings` is null until they save them once. */
  userSettings: (userId: number) =>
    json(GetUserSettingsResponse, "/api/settings", {
      headers: { "X-Studio-User-Id": String(userId) },
    }),
  updateUserSettings: (userId: number, settings: UserSettings) =>
    request("/api/settings", {
      ...send("PUT", { settings }),
      headers: { "Content-Type": "application/json", "X-Studio-User-Id": String(userId) },
    }).pipe(Effect.asVoid),
  cloudflareLogout: () => request("/auth/cloudflare/logout", send("POST", {})).pipe(Effect.asVoid),
  /** The local server's Cloudflare sign-in. The online Worker has no such API; it uses /auth/cloudflare/*. */
  localCloudflareStatus: () => json(GetCloudflareStatusResponse, "/api/cloudflare/status"),
  /** The URL Cloudflare asks the writer to authorize at; `returnTo` is the path to come back to. */
  startLocalCloudflareLogin: (returnTo: string) =>
    json(StartCloudflareLoginResponse, "/api/cloudflare/login", send("POST", { returnTo })).pipe(
      Effect.map(({ url }) => url),
    ),
  selectLocalCloudflareAccount: (accountId: string) =>
    request("/api/cloudflare/account", send("POST", { accountId })).pipe(Effect.asVoid),
  localCloudflareLogout: () =>
    request("/api/cloudflare/logout", send("POST", {})).pipe(Effect.asVoid),
  styleGuide: () => json(GetStyleGuideResponse, "/api/style-guide"),
  writingSuggestion: (body: z.input<typeof GenerateWritingSuggestionBody>, signal: AbortSignal) =>
    text("/api/writing-assist", { ...send("POST", body), signal }),
  /** Review findings; without this Accept header the server answers with Markdown. */
  reviewWriting: (body: z.input<typeof GenerateWritingSuggestionBody>, signal: AbortSignal) =>
    json(WritingReview, "/api/writing-assist", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal,
    }).pipe(Effect.map(({ findings }) => findings)),
  rewriteWritingSuggestion: (
    body: z.input<typeof GenerateWritingSuggestionBody>,
    signal: AbortSignal,
    onStage: (stage: WritingStage) => void,
  ) =>
    writingProgress(body, signal, onStage).pipe(
      Effect.flatMap((result) =>
        typeof result === "string" ? Effect.succeed(result) : Effect.fail(rewriteError),
      ),
    ),
  compareWritingSuggestion: (
    body: z.input<typeof GenerateWritingSuggestionBody>,
    signal: AbortSignal,
    onStage: (stage: WritingStage) => void,
  ) =>
    writingProgress({ ...body, compareRewrite: true }, signal, onStage).pipe(
      Effect.flatMap((result) =>
        typeof result === "string" ? Effect.fail(rewriteError) : Effect.succeed(result),
      ),
    ),
  /** Null when the local CLI runs without a workspace and has no session API. */
  session: () =>
    json(GetSessionResponse, "/api/session").pipe(
      Effect.catchIf(
        (error) => error._tag === "ApiResponseError" && error.status === 404,
        () => Effect.succeed(null),
      ),
    ),
  repositories: (page: number) =>
    json(ListRepositoriesResponse, "/api/repositories" + query("page", page)),
  branches: (repo: string, page: number) =>
    json(ListBranchesResponse, "/api/branches" + query("repo", repo) + "&page=" + page),
  /** Opens a repository; with `create`, first creates `branch` from `create.base` on GitHub. */
  selectRepository: (repo: string, branch: string, create?: { base: string }) =>
    text(
      "/api/repository",
      send("PUT", { repo, branch, ...(create && { create: true, base: create.base }) }),
    ),
  updateBookCover: (book: string, image: string, original: string | null) =>
    text("/api/book-cover" + query("book", book), send("PUT", { image, original })),
  /** Saves an image under images/ in the repository; resolves with its path, such as /images/a.png. */
  uploadImage: (name: string, image: string) => text("/api/image", send("PUT", { name, image })),
  library: () => json(GetLibraryResponse, "/api/library"),
  /** The branch that first brought the article or book in; null when GitHub cannot tell. */
  originBranch: (id: string) =>
    json(GetOriginBranchResponse, "/api/origin-branch" + query("id", id)).pipe(
      Effect.map(({ branch }) => branch),
    ),
  /** When the article or book first got `published: true`, from its commit history; null when unknown. */
  publishedDate: (id: string) =>
    json(GetPublishedDateResponse, "/api/published-date" + query("id", id)).pipe(
      Effect.map(({ date }) => date),
    ),
  read: (id: string, signal?: AbortSignal) => text("/api/source" + query("id", id), { signal }),
  readForSearch: (id: string, signal: AbortSignal) =>
    text("/api/source" + query("id", id) + "&purpose=search", { signal }),
  write: (id: string, source: string, original: string | null) =>
    text("/api/source" + query("id", id), send("PUT", { source, original })),
  createBook: (slug: string, title: string) => text("/api/books", send("POST", { slug, title })),
  renameBook: (from: string, to: string) => text("/api/books/rename", send("POST", { from, to })),
  deleteChapter: (slug: string, chapter: string, original: string) =>
    text("/api/chapters/delete", send("POST", { slug, chapter, original })),
  renameChapter: (slug: string, chapter: string, to: string) =>
    json(RenameChapterResponse, "/api/chapters/rename", send("POST", { slug, chapter, to })).pipe(
      Effect.map(({ id }) => id),
    ),
  createChapter: (slug: string, chapter: string, title: string) =>
    json(CreateChapterResponse, "/api/chapters", send("POST", { slug, chapter, title })).pipe(
      Effect.map(({ id }) => id),
    ),
  /** `preview` typesets only the start of the first chapter from the given unsaved print.yaml text. */
  bookPdf: (slug: string, online = false, preview?: { print: string }) => {
    const target =
      query("book", slug) +
      (preview ? "&preview=1&print=" + encodeURIComponent(preview.print) : "");
    return online
      ? json(GetBookSnapshotResponse, "/api/book-snapshot" + target).pipe(
          Effect.flatMap((input) =>
            Effect.tryPromise({
              try: async () => (await import("./browser-pdf.ts")).browserPdf(input),
              catch: (cause) =>
                new PdfError({ message: cause instanceof Error ? cause.message : String(cause) }),
            }),
          ),
        )
      : request("/api/book.pdf" + target).pipe(
          Effect.flatMap((response) =>
            Effect.tryPromise({ try: () => response.blob(), catch: payloadError }),
          ),
        );
  },
  preview: (id: string) => json(GetPreviewResponse, "/api/preview" + query("id", id)),
};

/** Runs an API Effect; a failure rejects with an Error whose message is shown to the user as is. */
export async function run<A>(program: Effect.Effect<A, ApiFailure>): Promise<A> {
  const result = await Effect.runPromise(program.pipe(Effect.result));
  if (result._tag === "Failure") throw Error(result.failure.message);
  return result.success;
}

type Promised<T> = {
  [K in keyof T]: T[K] extends (...args: infer P) => Effect.Effect<infer A, ApiFailure>
    ? (...args: P) => Promise<A>
    : never;
};

/** Bind the editor's requests to the workspace in which the tab opened, including delayed saves. */
export function workspaceApi(expected?: string) {
  const calls = Object.fromEntries(
    Object.entries(apiEffect).map(([name, call]) => [
      name,
      (...args: unknown[]) => {
        const effect = (call as (...args: unknown[]) => Effect.Effect<unknown, ApiFailure>)(
          ...args,
        );
        return run(Effect.provideService(effect, workspace, expected));
      },
    ]),
  ) as Promised<typeof apiEffect>;
  return { ...calls, workspace: expected };
}

/** Account requests and the standalone CLI have no selected repository. */
export const api = workspaceApi();

export const bookOf = (id: string) => (id.startsWith("books/") ? id.split("/")[1] : "");

export const defaultPrintSettings =
  'size: B5\ntitle: ""\nauthor: ""\nedition: ""\ncolophon: |\n  発行サークル・連絡先など\n';

export function templateFor(id: string) {
  if (id.endsWith("/print.yaml")) return defaultPrintSettings;
  if (id.endsWith("config.yaml"))
    return 'title: 新しい本\nsummary: ""\ntopics: []\npublished: false\nprice: 0\nchapters: []\n';
  if (id.startsWith("articles/"))
    return '---\ntitle: 新しい記事\nemoji: "📘"\ntype: tech\ntopics: []\npublished: false\n---\n\n';
  return "---\ntitle: 新しい章\n---\n\n";
}

export const newFilePattern =
  /^(articles\/[a-z0-9][a-z0-9._-]*\.md|books\/[a-z0-9][a-z0-9._-]*\/((config|print)\.yaml|[a-z0-9_-][a-z0-9._-]*\.md))$/;
