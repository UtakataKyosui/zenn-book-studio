import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { mcpPrompts, mcpTools } from "@utakatakyosui/zenn-book-mcp/catalog";
import { revisionOf } from "@utakatakyosui/zenn-book-mcp/remote";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { clearBlobCache } from "../../src/cloud/blob-cache.ts";
import { clearTreeCache } from "../../src/cloud/tree-cache.ts";
import { mcpApiHandler } from "../../src/cloud/mcp.ts";
import type { McpApiContext, McpEnv, McpProps } from "../../src/cloud/mcp-oauth.ts";

const origin = "https://studio.example";
const repo = "author/manuscripts";
const root = "/repos/" + repo;
const token = "gho_secret-github-token";

const article = [
  "---",
  'title: "記事"',
  "---",
  "",
  "導入です。",
  "",
  ":::message",
  "注意",
  ":::",
  "",
].join("\n");
// The pull request's branch already holds an earlier proposal for the same file.
const headArticle = article.replace("導入です。", "導入です。\n\n先に追記した段落です。");
const styleGuide = "「ですます」で書く。";

const props: McpProps = {
  githubToken: token,
  login: "author",
  userId: 4242,
  repo,
  branch: "main",
};

interface Pull {
  state?: string;
  head?: { ref: string; repo: { full_name: string } | null };
  base?: { ref: string };
}

/** A repository on GitHub: refs, commits, trees and blobs as the Git Data API shows them. */
function stubGithub(
  options: {
    files?: Record<string, string>;
    headFiles?: Record<string, string>;
    pulls?: Record<number, Pull>;
    forbid?: string[];
  } = {},
) {
  const calls: string[] = [];
  const blobs = new Map<string, string>();
  const blobId = (content: string) => {
    const found = [...blobs].find(([, value]) => value === content);
    if (found) return found[0];
    blobs.set("blob" + blobs.size, content);
    return "blob" + (blobs.size - 1);
  };
  const files = options.files ?? {
    "articles/a.md": article,
    "books/demo/config.yaml": "title: 本\nchapters: []\n",
    ".zenn-studio/style.md": styleGuide,
  };
  const commits = new Map<string, Record<string, string>>([
    ["main-sha", files],
    ["head-sha", { ...files, ...options.headFiles, "articles/a.md": headArticle }],
  ]);
  const branches = new Map<string, string>([
    ["main", "main-sha"],
    ["zenn-studio/mcp/exist1234", "head-sha"],
    ["zenn-studio/mcp/other-base", "head-sha"],
    ["feature/foo", "head-sha"],
  ]);
  const trees = new Map<string, Record<string, string>>();
  const pulls = new Map<number, Required<Pull>>();
  for (const [number, pull] of Object.entries(options.pulls ?? {}))
    pulls.set(Number(number), {
      state: pull.state ?? "open",
      head: pull.head ?? { ref: "zenn-studio/mcp/exist1234", repo: { full_name: repo } },
      base: pull.base ?? { ref: "main" },
    });
  const bodies: Record<string, any>[] = [];

  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (new Headers(init.headers).get("Authorization") !== "Bearer " + token)
      throw Error("Unexpected token for " + input);
    if (!url.pathname.startsWith(root)) throw Error("Unexpected GitHub request " + input);
    const path = url.pathname.slice(root.length);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    calls.push(`${method} ${path}`);
    if (method !== "GET") bodies.push({ method, path, ...body });
    if (options.forbid?.includes(`${method} ${path}`))
      return Response.json({ message: "Resource not accessible by integration" }, { status: 403 });
    const ref = path.match(/^\/git\/ref\/heads\/(.+)$/);
    if (ref) {
      const sha = branches.get(decodeURIComponent(ref[1]));
      return sha ? Response.json({ object: { sha } }) : Response.json({}, { status: 404 });
    }
    const commit = path.match(/^\/git\/commits\/(.+)$/);
    if (commit && method === "GET") return Response.json({ tree: { sha: "tree:" + commit[1] } });
    const tree = path.match(/^\/git\/trees\/(.+?)(\?.*)?$/);
    if (tree && method === "GET") {
      const listed = trees.get(tree[1]) ?? commits.get(tree[1].replace(/^tree:/, ""));
      if (!listed) return Response.json({}, { status: 404 });
      return Response.json({
        truncated: false,
        tree: Object.entries(listed).map(([entryPath, content]) => ({
          path: entryPath,
          type: "blob",
          mode: "100644",
          sha: blobId(content),
          size: new TextEncoder().encode(content).length,
        })),
      });
    }
    const blob = path.match(/^\/git\/blobs\/(.+)$/);
    if (blob) return new Response(blobs.get(blob[1])!);
    if (path === "/git/trees" && method === "POST") {
      const base = body.base_tree.replace(/^tree:/, "");
      const next = { ...commits.get(base) };
      for (const entry of body.tree) {
        if (entry.sha === null) delete next[entry.path];
        else next[entry.path] = entry.content;
      }
      trees.set("tree:new" + trees.size, next);
      return Response.json({ sha: "tree:new" + (trees.size - 1) });
    }
    if (path === "/git/commits" && method === "POST") {
      const sha = "commit" + commits.size;
      commits.set(sha, trees.get(body.tree)!);
      return Response.json({ sha });
    }
    if (path === "/git/refs" && method === "POST") {
      branches.set(String(body.ref).replace("refs/heads/", ""), body.sha);
      return Response.json({ ref: body.ref });
    }
    const patch = path.match(/^\/git\/refs\/heads\/(.+)$/);
    if (patch && method === "PATCH") {
      branches.set(decodeURIComponent(patch[1]), body.sha);
      return Response.json({ object: { sha: body.sha } });
    }
    if (path === "/pulls" && method === "POST") {
      pulls.set(7, {
        state: "open",
        head: { ref: body.head, repo: { full_name: repo } },
        base: { ref: body.base },
      });
      return Response.json({ number: 7, html_url: `https://github.com/${repo}/pull/7` });
    }
    const pull = path.match(/^\/pulls\/(\d+)$/);
    if (pull) {
      const found = pulls.get(Number(pull[1]));
      if (!found) return Response.json({}, { status: 404 });
      return Response.json({
        number: Number(pull[1]),
        html_url: `https://github.com/${repo}/pull/${pull[1]}`,
        ...found,
      });
    }
    throw Error("Unexpected GitHub request " + method + " " + input);
  });
  return {
    calls,
    bodies,
    branch: (name: string) => commits.get(branches.get(name) ?? ""),
    count: (call: string) => calls.filter((c) => c === call).length,
  };
}

const env = { APP_ORIGIN: origin } as McpEnv;

function context(overrides: Partial<McpProps> = {}, scope = ["mcp:read", "mcp:write"]) {
  return {
    props: { ...props, ...overrides },
    auth: { token: "mcp-access-token", audience: origin + "/mcp", scope },
    waitUntil() {},
    passThroughOnException() {},
  } as McpApiContext;
}

let client: Client | undefined;

/** An MCP client whose HTTP requests go straight to the handler of `/mcp`. */
async function connect(scope?: string[], environment: McpEnv = env) {
  const ctx = context({}, scope);
  const transport = new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
    fetch: async (input, init) => mcpApiHandler.fetch(new Request(input, init), environment, ctx),
  });
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client!.callTool({ name, arguments: args });
  return result as {
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: Record<string, any>;
  };
}

beforeEach(() => {
  client = undefined;
});

afterEach(async () => {
  await client?.close();
  vi.unstubAllGlobals();
  // Each test's fake repository numbers its blobs from "blob0" again, and reuses commit SHAs such
  // as "main-sha" for other files.
  clearBlobCache();
  clearTreeCache();
});

test("ローカル版のツールと PR を作る 2 つのツールを公開し、リンク先の取得は外す", async () => {
  const github = stubGithub();
  await connect();
  const { tools } = await client!.listTools();
  const local = mcpTools.map(({ name }) => name).filter((name) => name !== "fetch_linked_pages");
  expect(tools.map(({ name }) => name).sort()).toEqual(
    [
      ...local,
      "append_to_manuscript_pull_request",
      "create_manuscript_pull_request",
      "read_pull_request_manuscript",
    ].sort(),
  );
  for (const tool of tools) {
    if (tool.name.endsWith("_pull_request"))
      expect(tool.annotations).toEqual({ destructiveHint: false, openWorldHint: true });
    else expect(tool.annotations?.readOnlyHint).toBe(true);
  }
  const start = tools.find(({ name }) => name === "start_writing_assist");
  expect(JSON.stringify(start?.inputSchema)).not.toContain("researchLinks");
  expect(client!.getServerCapabilities()).not.toHaveProperty("sampling");
  const instructions = client!.getInstructions();
  expect(instructions).toContain("create_manuscript_pull_request");
  expect(instructions).not.toContain("保存しません");
  expect(instructions).not.toContain("fetch_linked_pages");
  // A remote client has no file to write, so approval leads to a pull request instead.
  const propose = tools.find(({ name }) => name === "propose_manuscript_update");
  expect(propose?.description).toContain("create_manuscript_pull_request");
  expect(propose?.description).not.toContain("クライアントの編集機能");
  const rewrite = await client!.getPrompt({
    name: "rewrite_manuscript",
    arguments: { id: "articles/a.md" },
  });
  const rewriteText = (rewrite.messages[0].content as { text: string }).text;
  expect(rewriteText).toContain("append_to_manuscript_pull_request");
  expect(rewriteText).not.toContain("ファイルに書き込む");
  // Listing the tools needs no repository access.
  expect(github.calls).toEqual([]);
});

test("Prompts と Resources（ガイド・スタイルガイド・原稿）を読める", async () => {
  stubGithub();
  await connect();
  const { prompts } = await client!.listPrompts();
  expect(prompts.map(({ name }) => name).sort()).toEqual(mcpPrompts.map(({ name }) => name).sort());

  const { resources } = await client!.listResources();
  expect(resources.map(({ uri }) => uri)).toEqual(
    expect.arrayContaining([
      "zenn-studio://guides/zenn-markdown",
      "zenn-studio://style-guide",
      "zenn-studio://manuscripts/articles/a.md",
    ]),
  );
  const guide = await client!.readResource({ uri: "zenn-studio://guides/zenn-markdown" });
  expect(guide.contents[0]).toMatchObject({ mimeType: "text/markdown" });
  expect((guide.contents[0] as { text: string }).text).toContain(":::message");
  const style = await client!.readResource({ uri: "zenn-studio://style-guide" });
  expect((style.contents[0] as { text: string }).text).toBe(styleGuide);
  const manuscript = await client!.readResource({
    uri: "zenn-studio://manuscripts/articles/a.md",
  });
  expect((manuscript.contents[0] as { text: string }).text).toBe(article);
});

test("スタイルガイドがなければ、ないと伝える", async () => {
  stubGithub({ files: { "articles/a.md": article } });
  await connect();
  const style = await client!.readResource({ uri: "zenn-studio://style-guide" });
  expect((style.contents[0] as { text: string }).text).toContain("ありません");
});

test("原稿の一覧と取得: 1 回の HTTP リクエストにつきスナップショットは 1 回で、ファイルも 1 回だけ読む", async () => {
  const github = stubGithub();
  await connect();
  const list = await call("list_manuscripts");
  expect(list.structuredContent?.manuscripts).toEqual([
    { id: "articles/a.md", kind: "article", title: "記事" },
    { id: "books/demo/config.yaml", kind: "book-config", title: "本" },
  ]);
  expect(github.count("GET /git/ref/heads/main")).toBe(1);

  const read = await call("read_manuscript", { id: "articles/a.md" });
  expect(read.structuredContent).toMatchObject({
    id: "articles/a.md",
    revision: revisionOf(article),
    metadata: '---\ntitle: "記事"\n---\n',
  });
  // The tool call is one more request, so one more snapshot, and no more.
  expect(github.count("GET /git/ref/heads/main")).toBe(2);

  const missing = await call("read_manuscript", { id: "articles/none.md" });
  expect(missing.isError).toBe(true);
  expect(missing.content[0].text).toContain("見つかりません");
});

test("propose_manuscript_update: 検証して全文を返し、読んだ後に変わっていれば stale にする", async () => {
  stubGithub();
  await connect();
  const ok = await call("propose_manuscript_update", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
    revision: revisionOf(article),
  });
  expect(ok.structuredContent).toMatchObject({ ok: true, id: "articles/a.md", changed: true });
  expect(ok.structuredContent?.proposedSource).toBe(article.trimEnd() + "\n\n続きの段落です。\n");

  const stale = await call("propose_manuscript_update", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
    revision: "0000000000000000",
  });
  expect(stale.structuredContent).toMatchObject({
    ok: false,
    failure: "stale",
    revision: revisionOf(article),
  });
});

test("PR を作る: 選んだブランチから zenn-studio/mcp/ のブランチを切り、既定ブランチには書かない", async () => {
  const github = stubGithub();
  await connect();
  const result = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
    revision: revisionOf(article),
    title: "続きを書く",
    body: "AI の提案",
  });
  const proposed = article.trimEnd() + "\n\n続きの段落です。\n";
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toMatchObject({
    ok: true,
    id: "articles/a.md",
    number: 7,
    url: `https://github.com/${repo}/pull/7`,
    revision: revisionOf(proposed),
  });
  const branch = result.structuredContent?.branch as string;
  expect(branch).toMatch(/^zenn-studio\/mcp\/[a-z0-9]+$/);
  expect(github.branch(branch)?.["articles/a.md"]).toBe(proposed);
  expect(github.branch("main")?.["articles/a.md"]).toBe(article);
  expect(github.calls.some((c) => c.startsWith("PATCH "))).toBe(false);
  expect(github.bodies.find((b) => b.path === "/pulls")).toMatchObject({
    title: "続きを書く",
    body: "AI の提案",
    head: branch,
    base: "main",
  });
  expect(JSON.stringify(result)).not.toContain(token);
});

test("PR を作る: タイトルを省略すると原稿 ID から付ける", async () => {
  const github = stubGithub();
  await connect();
  await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
  });
  expect(github.bodies.find((b) => b.path === "/pulls")?.title).toBe("update articles/a.md");
  expect(github.bodies.find((b) => b.path === "/git/commits")?.message).toBe(
    "studio: update articles/a.md",
  );
});

test("PR を作る: 検証に通らない提案と読んだ後の更新は PR にせず、結果を返す", async () => {
  const github = stubGithub();
  await connect();
  const stale = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
    revision: "0000000000000000",
  });
  expect(stale.structuredContent).toMatchObject({ ok: false, failure: "stale" });
  const notation = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "導入だけにしました。",
    task: "rewrite",
  });
  expect(notation.structuredContent).toMatchObject({ ok: false, failure: "zenn-notation" });
  const header = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "---\ntitle: x\n---\n導入です。",
    task: "rewrite",
  });
  expect(header.structuredContent).toMatchObject({ ok: false, failure: "yaml-header" });
  expect(github.bodies).toEqual([]);
});

test("PR を作る: 本の設定ファイルと存在しない原稿は拒否する", async () => {
  const github = stubGithub();
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  await connect();
  const config = await call("create_manuscript_pull_request", {
    id: "books/demo/config.yaml",
    suggestion: "title: x",
    task: "rewrite",
  });
  expect(config.isError).toBe(true);
  expect(config.content[0].text).toContain("Markdown");
  const missing = await call("create_manuscript_pull_request", {
    id: "articles/none.md",
    suggestion: "x",
    task: "continue",
  });
  expect(missing.isError).toBe(true);
  expect(missing.content[0].text).toContain("見つかりません");
  expect(errors).not.toHaveBeenCalled();
  expect(github.bodies).toEqual([]);
  errors.mockRestore();
});

test("PR を作る: mcp:write がなければ GitHub に触れずに断る", async () => {
  const github = stubGithub();
  await connect(["mcp:read"]);
  const create = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
  });
  const append = await call("append_to_manuscript_pull_request", {
    pullNumber: 7,
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
  });
  for (const result of [create, append]) {
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("mcp:write");
  }
  expect(github.calls).toEqual([]);
  // Reading still works.
  expect((await call("read_manuscript", { id: "articles/a.md" })).isError).toBeFalsy();
});

test("PR を作る: Pull requests の権限がなければ承認を促し、トークンは出さない", async () => {
  stubGithub({ forbid: ["POST /pulls"] });
  await connect();
  const result = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
  });
  expect(result.isError).toBe(true);
  expect(result.content[0].text).toContain("Pull requests の権限（Read and write）");
  expect(JSON.stringify(result)).not.toContain(token);
});

test("PR を作る: GitHub への接続が失敗しても内部の情報は返さない", async () => {
  stubGithub();
  vi.stubGlobal("fetch", async () => {
    throw new Error("connect ECONNRESET " + token);
  });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  await connect();
  const result = await call("create_manuscript_pull_request", {
    id: "articles/a.md",
    suggestion: "続きの段落です。",
    task: "continue",
  });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain(token);
  expect(JSON.stringify(errors.mock.calls)).not.toContain(token);
  errors.mockRestore();
});

test("PR の head の原稿を読み、その revision で追記できる", async () => {
  stubGithub({ pulls: { 12: {} } });
  await connect();
  const read = await call("read_pull_request_manuscript", { pullNumber: 12, id: "articles/a.md" });
  expect(read.isError).toBeFalsy();
  expect(read.structuredContent).toMatchObject({
    id: "articles/a.md",
    pullNumber: 12,
    branch: "zenn-studio/mcp/exist1234",
    revision: revisionOf(headArticle),
  });
  const missing = await call("read_pull_request_manuscript", {
    pullNumber: 99,
    id: "articles/a.md",
  });
  expect(missing.isError).toBe(true);
});

test("PR に追記する: PR の head ブランチの内容と revision を比べ、head ブランチにコミットを足す", async () => {
  const github = stubGithub({ pulls: { 12: {} } });
  await connect();
  const input = {
    pullNumber: 12,
    id: "articles/a.md",
    suggestion: "さらに続きます。",
    task: "continue" as const,
  };
  // The revision of the chosen branch is not the head's.
  const stale = await call("append_to_manuscript_pull_request", {
    ...input,
    revision: revisionOf(article),
  });
  expect(stale.structuredContent).toMatchObject({
    ok: false,
    failure: "stale",
    revision: revisionOf(headArticle),
  });
  expect(stale.structuredContent?.message).toContain("head");
  expect(github.calls.some((c) => c.startsWith("PATCH "))).toBe(false);

  const ok = await call("append_to_manuscript_pull_request", {
    ...input,
    revision: revisionOf(headArticle),
    message: "追記",
  });
  const proposed = headArticle.trimEnd() + "\n\nさらに続きます。\n";
  expect(ok.isError).toBeFalsy();
  expect(ok.structuredContent).toMatchObject({
    ok: true,
    number: 12,
    branch: "zenn-studio/mcp/exist1234",
    revision: revisionOf(proposed),
  });
  expect(github.branch("zenn-studio/mcp/exist1234")?.["articles/a.md"]).toBe(proposed);
  expect(github.branch("main")?.["articles/a.md"]).toBe(article);
  const patch = github.bodies.filter((b) => b.method === "PATCH");
  expect(patch).toEqual([
    expect.objectContaining({
      path: "/git/refs/heads/zenn-studio/mcp/exist1234",
      force: false,
    }),
  ]);
  expect(github.bodies.find((b) => b.path === "/git/commits")?.message).toBe("追記");
});

test("PR に追記する: zenn-studio/mcp/ 以外・フォーク・閉じた PR・別の base・存在しない PR は拒否する", async () => {
  const github = stubGithub({
    pulls: {
      1: { head: { ref: "feature/foo", repo: { full_name: repo } } },
      2: { head: { ref: "zenn-studio/mcp/abcd1234", repo: { full_name: "someone/manuscripts" } } },
      3: { state: "closed" },
      4: { base: { ref: "draft" } },
    },
  });
  await connect();
  const input = { id: "articles/a.md", suggestion: "続きです。", task: "continue" as const };
  const messages: string[] = [];
  for (const pullNumber of [1, 2, 3, 4, 99]) {
    const result = await call("append_to_manuscript_pull_request", { ...input, pullNumber });
    expect(result.isError).toBe(true);
    messages.push(result.content[0].text);
  }
  expect(messages[0]).toContain("zenn-studio/mcp/");
  expect(messages[1]).toContain("フォーク");
  expect(messages[2]).toContain("閉じ");
  expect(messages[3]).toContain("main");
  expect(messages[4]).toContain("見つかりません");
  expect(github.bodies).toEqual([]);
});

test("ツールの入力で、リポジトリやブランチやトークンは指定できない", async () => {
  stubGithub();
  await connect();
  const { tools } = await client!.listTools();
  for (const name of ["create_manuscript_pull_request", "append_to_manuscript_pull_request"]) {
    const properties = Object.keys(
      (tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as object,
    );
    expect(properties).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/repo|branch|token|base/i)]),
    );
  }
});

test("リクエストは GitHub のユーザー ID ごとの上限に数え、超えたら 429 にする", async () => {
  stubGithub();
  const limit = vi.fn(async () => ({ success: false }));
  const response = await mcpApiHandler.fetch(
    new Request(origin + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
    { ...env, API_RATE_LIMIT_MCP: { limit } } as McpEnv,
    context(),
  );
  expect(response.status).toBe(429);
  expect(limit).toHaveBeenCalledWith({ key: "4242" });
  expect(response.headers.get("Retry-After")).toBe("60");
});

test("セッションを持たず、GET と DELETE は受け付けない", async () => {
  stubGithub();
  for (const method of ["GET", "DELETE"]) {
    const response = await mcpApiHandler.fetch(
      new Request(origin + "/mcp", { method, headers: { Accept: "text/event-stream" } }),
      env,
      context(),
    );
    expect(response.status).toBe(405);
  }
  await connect();
  expect(client!.transport?.sessionId).toBeUndefined();
});
