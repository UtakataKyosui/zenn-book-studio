import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import {
  appendToManuscriptPullRequest,
  createManuscriptPullRequest,
} from "../../src/cloud/github-pull-request.ts";
import { HttpError } from "../../src/cloud/github.ts";
import { clearTreeCache } from "../../src/cloud/tree-cache.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  // Each test's fake repository reuses commit SHAs such as "main-sha" for other files.
  clearTreeCache();
});

const repo = "author/manuscripts";
const root = "/repos/" + repo;
const hex = (path: string) => Buffer.from(path).toString("hex");

interface Call {
  method: string;
  path: string;
  body: Record<string, any>;
}

interface Pull {
  state?: string;
  head?: { ref: string; repo: { full_name: string } | null };
  base?: { ref: string };
}

/** GitHub API のスタブ。`branches` がブランチ名からファイル内容への対応。 */
function stubGithub(
  options: {
    files?: Record<string, string>;
    pulls?: Record<number, Pull>;
    refExists?: number;
    forbid?: string[];
  } = {},
) {
  const files = options.files ?? { "articles/a.md": "old" };
  const calls: Call[] = [];
  const branches: Record<string, { sha: string; files: Record<string, string> }> = {
    main: { sha: "main-sha", files },
    "zenn-studio/mcp/exist1234": { sha: "pr-sha", files },
  };
  let refExists = options.refExists ?? 0;
  let tree: Record<string, string> = {};
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer user-token");
    assert.ok(url.pathname.startsWith(root));
    const path = url.pathname.slice(root.length);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    calls.push({ method, path, body });
    if (options.forbid?.some((p) => `${method} ${path}`.startsWith(p)))
      return Response.json({ message: "Resource not accessible by integration" }, { status: 403 });
    const ref = path.match(/^\/git\/ref\/heads\/(.+)$/);
    if (ref) {
      const branch = decodeURIComponent(ref[1]);
      const found = branches[branch];
      return found
        ? Response.json({ object: { sha: found.sha } })
        : Response.json({}, { status: 404 });
    }
    const commitRead = path.match(/^\/git\/commits\/(.+)$/);
    if (commitRead && method === "GET")
      return Response.json({ tree: { sha: "tree-" + commitRead[1] } });
    const treeRead =
      path.match(/^\/git\/trees\/tree-(.+)\?/) ?? path.match(/^\/git\/trees\/tree-(.+)$/);
    if (treeRead && method === "GET") {
      const found = Object.values(branches).find((b) => b.sha === treeRead[1]);
      return Response.json({
        truncated: false,
        tree: Object.entries(found?.files ?? {}).map(([p, c]) => ({
          path: p,
          sha: hex(p),
          type: "blob",
          mode: "100644",
          size: Buffer.byteLength(c),
        })),
      });
    }
    const blob = path.match(/^\/git\/blobs\/(.+)$/);
    if (blob) {
      return new Response(files[Buffer.from(blob[1], "hex").toString()]);
    }
    if (path === "/git/trees" && method === "POST") {
      tree = Object.fromEntries(body.tree.map((e: any) => [e.path, e.content ?? null]));
      return Response.json({ sha: "new-tree" });
    }
    if (path === "/git/commits" && method === "POST") return Response.json({ sha: "new-commit" });
    if (path === "/git/refs" && method === "POST") {
      if (refExists > 0) {
        refExists--;
        return Response.json({ message: "Reference already exists" }, { status: 422 });
      }
      branches[body.ref.replace("refs/heads/", "")] = { sha: body.sha, files };
      return Response.json({ ref: body.ref });
    }
    const patch = path.match(/^\/git\/refs\/heads\/(.+)$/);
    if (patch && method === "PATCH") return Response.json({ object: { sha: body.sha } });
    if (path === "/pulls" && method === "POST")
      return Response.json({ number: 7, html_url: "https://github.com/" + repo + "/pull/7" });
    const pull = path.match(/^\/pulls\/(\d+)$/);
    if (pull) {
      const found = options.pulls?.[Number(pull[1])];
      if (!found) return Response.json({}, { status: 404 });
      return Response.json({
        number: Number(pull[1]),
        html_url: "https://github.com/" + repo + "/pull/" + pull[1],
        state: found.state ?? "open",
        head: found.head ?? { ref: "zenn-studio/mcp/exist1234", repo: { full_name: repo } },
        base: found.base ?? { ref: "main" },
      });
    }
    throw Error("Unexpected GitHub request " + method + " " + input);
  });
  return { calls, tree: () => tree };
}

const call = (calls: Call[], method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path);

async function rejects(promise: Promise<unknown>, status: number, message?: string) {
  const error = await promise.then(
    () => assert.fail("must reject"),
    (e: unknown) => e,
  );
  assert.ok(error instanceof HttpError, String(error));
  assert.equal(error.status, status);
  if (message) assert.ok(error.message.includes(message), error.message);
}

test("PR を作る: ブランチはコミットを指して作り、既定ブランチへは push しない", async () => {
  const github = stubGithub();
  const result = await createManuscriptPullRequest("user-token", repo, "main", {
    changes: [
      { path: "articles/a.md", source: "new", original: "old" },
      { path: "articles/b.md", source: "created", original: null },
    ],
    title: "  第1章を\n推敲  ",
    body: "説明",
  });
  assert.match(result.branch, /^zenn-studio\/mcp\/[a-z0-9]{8}$/);
  assert.deepEqual(result, {
    number: 7,
    url: "https://github.com/author/manuscripts/pull/7",
    branch: result.branch,
    head: "new-commit",
  });
  assert.deepEqual(
    github.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`),
    ["POST /git/trees", "POST /git/commits", "POST /git/refs", "POST /pulls"],
  );
  const [tree] = call(github.calls, "POST", "/git/trees");
  assert.equal(tree.body.base_tree, "tree-main-sha");
  assert.deepEqual(
    tree.body.tree.map((e: any) => [e.path, e.content]),
    [
      ["articles/a.md", "new"],
      ["articles/b.md", "created"],
    ],
  );
  const [commit] = call(github.calls, "POST", "/git/commits");
  assert.deepEqual(commit.body, {
    message: "studio: 第1章を 推敲",
    tree: "new-tree",
    parents: ["main-sha"],
  });
  const [ref] = call(github.calls, "POST", "/git/refs");
  assert.deepEqual(ref.body, { ref: "refs/heads/" + result.branch, sha: "new-commit" });
  const [pull] = call(github.calls, "POST", "/pulls");
  assert.deepEqual(pull.body, {
    title: "第1章を 推敲",
    head: result.branch,
    base: "main",
    body: "説明",
  });
  assert.equal(call(github.calls, "PATCH", "/git/refs/heads/main").length, 0);
});

test("PR を作る: original が現在の内容と違えば 409 で、ブランチも作らない", async () => {
  const github = stubGithub();
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", {
      changes: [{ path: "articles/a.md", source: "new", original: "stale" }],
      title: "t",
    }),
    409,
    "再読込",
  );
  assert.equal(call(github.calls, "POST", "/git/refs").length, 0);
  assert.equal(call(github.calls, "POST", "/pulls").length, 0);
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", {
      changes: [{ path: "articles/a.md", source: "new", original: null }],
      title: "t",
    }),
    409,
  );
});

test("PR を作る: 入力を検証する", async () => {
  stubGithub();
  const ok = [{ path: "articles/a.md", source: "new", original: "old" }];
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", {
      changes: [{ path: "../x.md", source: "x", original: null }],
      title: "t",
    }),
    400,
    "パス",
  );
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", { changes: ok, title: " " }),
    400,
  );
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", { changes: [], title: "t" }),
    400,
  );
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", {
      changes: [{ path: "articles/a.md", source: "old", original: "old" }],
      title: "t",
    }),
    400,
    "変更がありません",
  );
});

test("PR を作る: ブランチ名が衝突したら別の ID でやり直す", async () => {
  const github = stubGithub({ refExists: 2 });
  const result = await createManuscriptPullRequest("user-token", repo, "main", {
    changes: [{ path: "articles/a.md", source: "new", original: "old" }],
    title: "t",
  });
  const refs = call(github.calls, "POST", "/git/refs");
  assert.equal(refs.length, 3);
  assert.equal(new Set(refs.map((r) => r.body.ref)).size, 3);
  assert.equal(refs[2].body.ref, "refs/heads/" + result.branch);
  assert.equal(call(github.calls, "POST", "/git/commits").length, 1);

  stubGithub({ refExists: 10 });
  await rejects(
    createManuscriptPullRequest("user-token", repo, "main", {
      changes: [{ path: "articles/a.md", source: "new", original: "old" }],
      title: "t",
    }),
    409,
  );
});

test("PR を作る: Pull requests の権限がなければ承認を促す 403 にし、ブランチ名を伝える", async () => {
  const github = stubGithub({ forbid: ["POST /pulls"] });
  const error = await createManuscriptPullRequest("user-token", repo, "main", {
    changes: [{ path: "articles/a.md", source: "new", original: "old" }],
    title: "t",
  }).then(
    () => assert.fail("must reject"),
    (e: unknown) => e,
  );
  assert.ok(error instanceof HttpError);
  assert.equal(error.status, 403);
  assert.ok(error.message.includes("Pull requests の権限（Read and write）を承認してください"));
  assert.ok(error.message.includes("Installed GitHub Apps"));
  const [ref] = call(github.calls, "POST", "/git/refs");
  assert.ok(error.message.includes(ref.body.ref.replace("refs/heads/", "")));
  assert.equal(call(github.calls, "DELETE", "/git/refs").length, 0);
});

test("PR に追記する: head ブランチへ force なしでコミットを足す", async () => {
  const github = stubGithub({ pulls: { 7: {} } });
  const result = await appendToManuscriptPullRequest("user-token", repo, 7, {
    changes: [{ path: "articles/a.md", source: "newer", original: "old" }],
    message: "追記",
  });
  assert.deepEqual(result, {
    number: 7,
    url: "https://github.com/author/manuscripts/pull/7",
    branch: "zenn-studio/mcp/exist1234",
    head: "new-commit",
  });
  const [commit] = call(github.calls, "POST", "/git/commits");
  assert.deepEqual(commit.body, { message: "追記", tree: "new-tree", parents: ["pr-sha"] });
  const [patch] = call(github.calls, "PATCH", "/git/refs/heads/zenn-studio/mcp/exist1234");
  assert.deepEqual(patch.body, { sha: "new-commit", force: false });
  assert.equal(call(github.calls, "POST", "/git/refs").length, 0);
});

test("PR に追記する: head ブランチの内容と食い違えば 409", async () => {
  const github = stubGithub({ pulls: { 7: {} } });
  await rejects(
    appendToManuscriptPullRequest("user-token", repo, 7, {
      changes: [{ path: "articles/a.md", source: "x", original: "from-main-before" }],
    }),
    409,
  );
  assert.equal(call(github.calls, "PATCH", "/git/refs/heads/zenn-studio/mcp/exist1234").length, 0);
});

test("PR に追記する: 対象外の PR は拒否する", async () => {
  const changes = [{ path: "articles/a.md", source: "x", original: "old" }];
  stubGithub({
    pulls: {
      1: { head: { ref: "feature/foo", repo: { full_name: repo } } },
      2: { state: "closed" },
      3: { head: { ref: "zenn-studio/mcp/abcd1234", repo: { full_name: "someone/manuscripts" } } },
      4: { head: { ref: "zenn-studio/mcp/abcd1234", repo: null } },
      5: { head: { ref: "zenn-studio/mcp/", repo: { full_name: repo } } },
    },
  });
  await rejects(
    appendToManuscriptPullRequest("user-token", repo, 1, { changes }),
    403,
    "zenn-studio/mcp/",
  );
  await rejects(appendToManuscriptPullRequest("user-token", repo, 2, { changes }), 409, "閉じ");
  await rejects(appendToManuscriptPullRequest("user-token", repo, 3, { changes }), 403, "フォーク");
  await rejects(appendToManuscriptPullRequest("user-token", repo, 4, { changes }), 403, "フォーク");
  await rejects(appendToManuscriptPullRequest("user-token", repo, 5, { changes }), 403);
  await rejects(appendToManuscriptPullRequest("user-token", repo, 99, { changes }), 404, "PR");
  await rejects(appendToManuscriptPullRequest("user-token", repo, 0, { changes }), 400);
});

test("PR に追記する: baseBranch を渡すと、base が違う PR は拒否する", async () => {
  const github = stubGithub({ pulls: { 7: {}, 8: { base: { ref: "draft" } } } });
  const changes = [{ path: "articles/a.md", source: "x", original: "old" }];
  await appendToManuscriptPullRequest("user-token", repo, 7, { changes, baseBranch: "main" });
  await rejects(
    appendToManuscriptPullRequest("user-token", repo, 8, { changes, baseBranch: "main" }),
    403,
    "main",
  );
  assert.equal(call(github.calls, "PATCH", "/git/refs/heads/zenn-studio/mcp/exist1234").length, 1);
});

test("PR を作る: ブランチの作成が 403 なら Pull requests ではなく Contents の権限と ruleset を案内する", async () => {
  const github = stubGithub({ forbid: ["POST /git/refs"] });
  const error = await createManuscriptPullRequest("user-token", repo, "main", {
    changes: [{ path: "articles/a.md", source: "new", original: "old" }],
    title: "t",
  }).then(
    () => assert.fail("must reject"),
    (e: unknown) => e,
  );
  assert.ok(error instanceof HttpError);
  assert.equal(error.status, 403);
  assert.ok(error.message.includes("ブランチを作れませんでした"));
  assert.ok(error.message.includes("Contents の権限"));
  assert.ok(error.message.includes("ruleset"));
  assert.ok(!error.message.includes("Pull requests"));
  assert.equal(call(github.calls, "POST", "/pulls").length, 0);
});

test("PR に追記する: PR の読み取りが 403 なら権限の承認を促す", async () => {
  stubGithub({ pulls: { 7: {} }, forbid: ["GET /pulls/7"] });
  await rejects(
    appendToManuscriptPullRequest("user-token", repo, 7, {
      changes: [{ path: "articles/a.md", source: "x", original: "old" }],
    }),
    403,
    "Pull requests の権限（Read and write）",
  );
});
