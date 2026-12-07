/**
 * The remote MCP endpoint (`/mcp`): the protected resource of {@link createMcpOAuthProvider}.
 *
 * It serves the same tools, Resources and Prompts as the local server (`@utakatakyosui/zenn-book-mcp`)
 * over the GitHub repository and branch fixed in the grant's props, and adds two tools that write.
 * The language model is the client's: the server never samples, and `fetch_linked_pages` stays off
 * until Worker-side fetching has its own guard against private addresses.
 *
 * Transport. Streamable HTTP without sessions. Every HTTP request gets a new server from
 * `createMcpHandler` (`@modelcontextprotocol/server`), which serves the 2026-07-28 protocol and,
 * for 2025-era clients, a stateless fallback that answers GET and DELETE with 405: a Worker keeps
 * no state between requests, so there is no server-initiated message to wait for on a stream.
 * The handler checks neither Host nor Origin. The entry pins the Host to `APP_ORIGIN`, and the
 * endpoint is reachable only with a bearer token, which a page in a browser cannot obtain, so there
 * is no allowlist of Origins: browser-based MCP clients stay supported (the provider adds CORS).
 *
 * Reading. One GitHub snapshot per HTTP request, taken on first use (`tools/list` takes none), and
 * each file is fetched once per request.
 *
 * Writing. Both tools end in a pull request and never push to the default branch or to the branch
 * the person chose (see `github-pull-request.ts`): the client calls them only after the person
 * approved a proposal. They need the `mcp:write` scope. The repository, the base branch and the
 * GitHub token come from the grant's props, never from tool input. Conflicts are found by
 * comparing the `revision` the client read with the file being written: `create_…` compares with
 * the chosen branch, `append_…` with the head of the pull request.
 *
 * Rate limit. Each HTTP request counts against `API_RATE_LIMIT_MCP`, keyed by the GitHub user ID.
 */
import { createMcpHandler, type CallToolResult } from "@modelcontextprotocol/server";
import {
  createStudioMcpServer,
  json,
  ManuscriptId,
  maxText,
  ProtectedBlocks,
  proposeManuscriptUpdate,
  revisionOf,
  Task,
  toolError,
  type ManuscriptSource,
} from "@utakatakyosui/zenn-book-mcp/remote";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import { z } from "zod";
import {
  appendToManuscriptPullRequest,
  createManuscriptPullRequest,
  findAppendablePullRequest,
  mcpBranchPrefix,
} from "./github-pull-request.ts";
import {
  GithubLibrary,
  HttpError,
  manuscriptPath,
  readStyleGuide,
  type Snapshot,
} from "./github.ts";
import type { McpApiContext, McpEnv, McpHandler } from "./mcp-oauth.ts";
import { logWorkerError } from "./observability.ts";
import { rateLimitMcp } from "./rate-limit.ts";

const writeScope = "mcp:write";

const noWriteScope =
  "この接続には書き込み権限（mcp:write）がありません。MCP クライアントの接続をいったん解除し、書き込みを許可してつなぎ直してください";
const internalError = "サーバー内部でエラーが発生しました。時間をおいて再試行してください";
const configFile = "本の設定ファイルには提案を適用できません。Markdown の原稿を指定してください";
const maxTitle = 256;
const maxBody = 65_536;

/**
 * Reads the manuscripts of `library`'s branch. The snapshot is taken on first use, and a file
 * or the style guide is fetched at most once, so a request makes each GitHub call once.
 */
function githubSource(library: GithubLibrary): ManuscriptSource {
  let snapshot: Promise<Snapshot> | undefined;
  const take = () => (snapshot ??= library.snapshot());
  const files = new Map<string, Promise<string>>();
  let styleGuide: Promise<string | null> | undefined;
  return {
    async list() {
      return library.files(await take());
    },
    read(id) {
      let text = files.get(id);
      if (!text) {
        text = (async () => {
          const found = await take();
          // A manuscript that is not in the tree is new; anything else that cannot be read is an error.
          if (manuscriptPath.test(id) && !found.entries.some((entry) => entry.path === id))
            throw Object.assign(new HttpError(404, "ファイルが見つかりません"), { code: "ENOENT" });
          return library.read(found, id);
        })();
        files.set(id, text);
      }
      return text;
    },
    styleGuide() {
      return (styleGuide ??= take().then(
        async (found) => (await readStyleGuide(library, found))?.text ?? null,
      ));
    },
  };
}

const prInput = {
  id: ManuscriptId,
  suggestion: z
    .string()
    .max(maxText)
    .describe("rewrite では推敲後の本文全体、continue では末尾に追加する文章"),
  task: Task,
  blocks: ProtectedBlocks.optional().describe("protect_zenn_notation が返した blocks"),
  revision: z
    .string()
    .max(64)
    .optional()
    .describe("read_manuscript が返した revision。原稿が読んだ後に変わっていないか確かめます"),
};

const writeAnnotations = { destructiveHint: false, openWorldHint: true };

/** Checks a suggestion against `current` and returns the file as it would be saved, or the refusal. */
function propose(
  id: string,
  current: string,
  input: {
    suggestion: string;
    task: "rewrite" | "continue";
    blocks?: { id: string; raw: string }[];
    revision?: string;
  },
) {
  if (id.endsWith(".yaml")) throw new HttpError(400, configFile);
  return proposeManuscriptUpdate(current, input);
}

/** The pull request tools, for the grant in `ctx`. */
function registerPullRequestTools(
  server: ReturnType<typeof createStudioMcpServer>,
  ctx: McpApiContext,
  request: Request,
  source: ManuscriptSource,
) {
  const { githubToken: token, repo, branch: baseBranch } = ctx.props;

  /** Runs a write tool: needs `mcp:write`, and turns failures into tool errors without internals. */
  const write = async (run: () => Promise<CallToolResult>): Promise<CallToolResult> => {
    if (!ctx.auth.scope.includes(writeScope)) return toolError(new Error(noWriteScope));
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpError) return toolError(error);
      logWorkerError(request, 500, error);
      return toolError(new Error(internalError));
    }
  };

  server.registerTool(
    "create_manuscript_pull_request",
    {
      title: "更新案から PR を作成",
      description: `利用者が propose_manuscript_update の更新案を承認したあとに呼びます。原稿の提案を検証し、既定ブランチにも選んだブランチにも直接書かず、選んだブランチから ${mcpBranchPrefix} のブランチを作って 1 コミットし、そのブランチから選んだブランチへの PR を作ります。利用者は GitHub で PR を確認してマージします。revision を渡すと、読んだ後に原稿が変わっていないかを確かめます。PR に続けて追記するときは append_to_manuscript_pull_request を使います。`,
      inputSchema: z.object({
        ...prInput,
        title: z
          .string()
          .max(maxTitle)
          .optional()
          .describe("PR のタイトル。省略すると「update <id>」"),
        body: z.string().max(maxBody).optional().describe("PR の説明"),
      }),
      annotations: writeAnnotations,
    },
    ({ id, title, body, ...input }) =>
      write(async () => {
        const current = await source.read(id);
        const result = propose(id, current, input);
        if (!result.ok) return json(result);
        const pull = await createManuscriptPullRequest(token, repo, baseBranch, {
          changes: [{ path: id, source: result.proposedSource, original: current }],
          title: title?.trim() || "update " + id,
          body,
        });
        return json({ ok: true, id, ...pull, revision: revisionOf(result.proposedSource) });
      }),
  );

  server.registerTool(
    "read_pull_request_manuscript",
    {
      title: "PR の head の原稿を取得",
      description: `append_to_manuscript_pull_request が stale を返したときなどに、追記先の PR（${mcpBranchPrefix} のブランチを head にした、開いている PR）の head ブランチにある原稿を読みます。read_manuscript と同じ形で、YAML ヘッダー（metadata）と本文（body）、revision を返します。追記の revision には、ここで読んだ値を渡せます。`,
      inputSchema: z.object({
        pullNumber: z.number().int().positive().describe("読む PR の番号"),
        id: ManuscriptId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ pullNumber, id }) => {
      try {
        const pull = await findAppendablePullRequest(token, repo, pullNumber, baseBranch);
        const text = await githubSource(new GithubLibrary(token, repo, pull.branch)).read(id);
        const { metadata, body } = id.endsWith(".yaml")
          ? { metadata: "", body: text }
          : splitManuscript(text);
        return json({
          id,
          pullNumber,
          branch: pull.branch,
          revision: revisionOf(text),
          metadata,
          body,
        });
      } catch (error) {
        if (error instanceof HttpError) return toolError(error);
        logWorkerError(request, 500, error);
        return toolError(new Error(internalError));
      }
    },
  );

  server.registerTool(
    "append_to_manuscript_pull_request",
    {
      title: "既存の PR に追記",
      description: `利用者が更新案を承認したあとに呼びます。create_manuscript_pull_request で作った PR（接続先のリポジトリで、${mcpBranchPrefix} のブランチを head にし、接続時に選んだブランチを base にした、開いている PR）の head ブランチに、更新案のコミットを 1 つ足します。既定ブランチにも選んだブランチにも直接書きません。原稿は PR の head ブランチのものと比べます。revision には、create_manuscript_pull_request か直前の追記が返した revision を渡すと、その後に PR の原稿が変わっていないかを確かめます。`,
      inputSchema: z.object({
        pullNumber: z.number().int().positive().describe("追記する PR の番号"),
        ...prInput,
        message: z
          .string()
          .max(maxTitle)
          .optional()
          .describe("コミットメッセージ。省略すると定型文"),
      }),
      annotations: writeAnnotations,
    },
    ({ pullNumber, id, message, ...input }) =>
      write(async () => {
        const pull = await findAppendablePullRequest(token, repo, pullNumber, baseBranch);
        // The file is read from the pull request's head, which is where the commit goes.
        const source = githubSource(new GithubLibrary(token, repo, pull.branch));
        const current = await source.read(id);
        const result = propose(id, current, input);
        if (!result.ok)
          return json(
            result.failure === "stale"
              ? {
                  ...result,
                  message:
                    "PR の head ブランチの原稿が、渡された revision の後に更新されています。利用者に確認し、read_pull_request_manuscript で head の原稿を読み直し、返された revision を指定して呼び直してください",
                }
              : result,
          );
        const appended = await appendToManuscriptPullRequest(token, repo, pullNumber, {
          changes: [{ path: id, source: result.proposedSource, original: current }],
          message,
          baseBranch,
        });
        return json({ ok: true, id, ...appended, revision: revisionOf(result.proposedSource) });
      }),
  );
}

/** The handler of `/mcp`. */
export const mcpApiHandler: McpHandler<McpApiContext> = {
  async fetch(request: Request, env: McpEnv, ctx: McpApiContext) {
    const limited = await rateLimitMcp(request, env, ctx.props.userId);
    if (limited) return limited;
    const { githubToken, repo, branch } = ctx.props;
    const source = githubSource(new GithubLibrary(githubToken, repo, branch));
    const handler = createMcpHandler(
      () => {
        const server = createStudioMcpServer({ source, pullRequests: true });
        registerPullRequestTools(server, ctx, request, source);
        return server;
      },
      // Nothing is published between requests, so a subscription would only hold a connection open.
      { maxSubscriptions: 0 },
    );
    return handler.fetch(request);
  },
};
