import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import {
  appendToPullRequest,
  clearBlobCache,
  clearTreeCache,
  createPullRequest,
  GithubStore,
  HttpError,
} from "../src/index.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  clearTreeCache();
  clearBlobCache();
});

const root = "/repos/o/r";

interface Call {
  method: string;
  path: string;
  body: any;
}

/** A GitHub with one branch holding `docs/a.md` ("old"), recording every call. */
function stubGithub(options: { head?: string; pull?: unknown } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const path = url.pathname.slice(root.length) || "/";
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    if (method === "GET" && path.startsWith("/git/ref/heads/"))
      return Response.json({ object: { sha: options.head ?? "c1" } });
    if (method === "GET" && path.startsWith("/git/commits/"))
      return Response.json({ tree: { sha: "t1" } });
    if (method === "GET" && path === "/git/trees/t1")
      return Response.json({
        truncated: false,
        tree: [
          { path: "docs/a.md", type: "blob", mode: "100644", sha: "b1", size: 3 },
          { path: "notes.txt", type: "blob", mode: "100644", sha: "b2", size: 1 },
        ],
      });
    if (method === "GET" && path === "/git/blobs/b1") return new Response("old");
    if (method === "POST" && path === "/git/trees") return Response.json({ sha: "t2" });
    if (method === "POST" && path === "/git/commits") return Response.json({ sha: "c2" });
    if (method === "PATCH" || (method === "POST" && path === "/git/refs")) return Response.json({});
    if (method === "POST" && path === "/pulls")
      return Response.json({ number: 7, html_url: "https://github.com/o/r/pull/7" });
    if (method === "GET" && path === "/pulls/7") return Response.json(options.pull);
    throw Error("Unexpected GitHub request " + method + " " + input);
  });
  return calls;
}

const store = () =>
  new GithubStore({
    token: "user-token",
    repo: "o/r",
    branch: "feature/x",
    isListed: (path) => path.endsWith(".md"),
  });

test("an unchanged branch costs one ref request after the first snapshot", async () => {
  const calls = stubGithub();
  await store().snapshot();
  assert.equal(calls.length, 3);
  const again = await store().snapshot();
  assert.equal(calls.length, 4);
  assert.equal(again.tree, "t1");
});

test("the branch name is encoded per segment and the token is sent as a bearer", async () => {
  const seen: Headers[] = [];
  stubGithub();
  const fetchStub = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init: RequestInit) => {
    seen.push(new Headers(init.headers));
    return fetchStub(input, init);
  });
  await store().snapshot();
  assert.equal(seen[0].get("Authorization"), "Bearer user-token");
  assert.equal(seen[0].get("User-Agent"), "github-content-store");
});

test("files lists only what isListed accepts, and read refuses paths that are not editable", async () => {
  stubGithub();
  const library = store();
  const snapshot = await library.snapshot();
  assert.deepEqual(library.files(snapshot), ["docs/a.md"]);
  assert.equal(await library.read(snapshot, "docs/a.md"), "old");
  await assert.rejects(
    library.read(snapshot, "notes.txt"),
    (error) => error instanceof HttpError && error.status === 400,
  );
  assert.equal(library.revision(snapshot, "docs/a.md"), "b1");
});

test("commit writes one commit and moves the ref without force", async () => {
  const calls = stubGithub();
  const library = store();
  const snapshot = await library.snapshot();
  await library.commit(snapshot, [{ path: "docs/a.md", source: "new", original: "old" }], "edit a");
  const writes = calls.filter((c) => c.method !== "GET");
  assert.deepEqual(
    writes.map((c) => c.path),
    ["/git/trees", "/git/commits", "/git/refs/heads/feature/x"],
  );
  assert.equal(writes[0].body.base_tree, "t1");
  assert.deepEqual(writes[1].body.parents, ["c1"]);
  assert.deepEqual(writes[2].body, { sha: "c2", force: false });
});

test("commit writes nothing when the file changed after it was read", async () => {
  const calls = stubGithub();
  const library = store();
  const snapshot = await library.snapshot();
  await assert.rejects(
    library.commit(snapshot, [{ path: "docs/a.md", source: "new", original: "other" }], "m"),
    (error) => error instanceof HttpError && error.status === 409,
  );
  await assert.rejects(
    library.commit(snapshot, [{ path: "docs/a.md", source: "new", original: null }], "m"),
    (error) => error instanceof HttpError && error.status === 409,
  );
  assert.equal(calls.filter((c) => c.method !== "GET").length, 0);
});

test("messages can be replaced", async () => {
  stubGithub();
  const library = new GithubStore({
    token: "t",
    repo: "o/r",
    branch: "main",
    messages: { stale: "changed" },
  });
  const snapshot = await library.snapshot();
  await assert.rejects(
    library.commit(snapshot, [{ path: "docs/a.md", source: "x", original: "y" }], "m"),
    /changed/,
  );
});

test("a pull request starts from a prefixed branch and never touches the base", async () => {
  const calls = stubGithub();
  const result = await createPullRequest(
    { token: "t", repo: "o/r", branchPrefix: "bot/" },
    "main",
    { title: " Fix\n docs ", changes: [{ path: "docs/a.md", source: "new", original: "old" }] },
  );
  assert.equal(result.number, 7);
  assert.match(result.branch, /^bot\/[a-z0-9]{8}$/);
  const refs = calls.filter((c) => c.method !== "GET" && c.path.includes("refs"));
  assert.deepEqual(
    refs.map((c) => c.path),
    ["/git/refs"],
  );
  assert.equal(refs[0].body.ref, "refs/heads/" + result.branch);
  assert.equal(calls.find((c) => c.path === "/pulls")?.body.title, "Fix docs");
});

test("appending is refused for pull requests outside the prefix or from forks", async () => {
  const options = { token: "t", repo: "o/r", branchPrefix: "bot/" };
  const input = { changes: [{ path: "docs/a.md", source: "new", original: "old" }] };
  stubGithub({
    pull: {
      number: 7,
      html_url: "u",
      state: "open",
      head: { ref: "other/x", repo: { full_name: "o/r" } },
    },
  });
  await assert.rejects(
    appendToPullRequest(options, 7, input),
    (error) => error instanceof HttpError && error.status === 403,
  );
  stubGithub({
    pull: {
      number: 7,
      html_url: "u",
      state: "open",
      head: { ref: "bot/x", repo: { full_name: "fork/r" } },
    },
  });
  await assert.rejects(
    appendToPullRequest(options, 7, input),
    (error) => error instanceof HttpError && error.status === 403,
  );
});

test("appending adds a commit to the head branch without force", async () => {
  const calls = stubGithub({
    pull: {
      number: 7,
      html_url: "u",
      state: "open",
      head: { ref: "bot/x", repo: { full_name: "O/R" } },
      base: { ref: "main" },
    },
  });
  const result = await appendToPullRequest({ token: "t", repo: "o/r", branchPrefix: "bot/" }, 7, {
    changes: [{ path: "docs/a.md", source: "new", original: "old" }],
    baseBranch: "main",
  });
  assert.equal(result.branch, "bot/x");
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch?.path, "/git/refs/heads/bot/x");
  assert.deepEqual(patch?.body, { sha: "c2", force: false });
});
