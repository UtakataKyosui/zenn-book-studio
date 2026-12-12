import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import { GithubLibrary, HttpError } from "../../src/cloud/github.ts";
import { cachedTree, clearTreeCache } from "../../src/cloud/tree-cache.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  clearTreeCache();
});

const root = "/repos/author/manuscripts";

/** A branch whose head the test moves; each commit "c<n>" has the tree "t<n>" with one file. */
function stubGithub() {
  const state = { head: "c1", truncated: false, gate: null as Promise<void> | null };
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input).pathname.slice(root.length);
    calls.push(path);
    if (path === "/git/ref/heads/main") return Response.json({ object: { sha: state.head } });
    const commit = path.match(/^\/git\/commits\/c(\d+)$/);
    if (commit) {
      await state.gate;
      return Response.json({ tree: { sha: "t" + commit[1] } });
    }
    const tree = path.match(/^\/git\/trees\/t(\d+)$/);
    if (tree)
      return Response.json({
        truncated: state.truncated,
        tree: [
          { path: `articles/a${tree[1]}.md`, type: "blob", mode: "100644", sha: "b" + tree[1] },
        ],
      });
    throw Error("Unexpected GitHub request " + input);
  });
  const reads = () => calls.filter((c) => /^\/git\/(commits|trees)\//.test(c)).length;
  return { state, calls, reads };
}

const library = () => new GithubLibrary("user-token", "author/manuscripts", "main");

test("a second snapshot of an unchanged branch reads only the ref", async () => {
  const github = stubGithub();
  const first = await library().snapshot();
  assert.deepEqual(github.calls, ["/git/ref/heads/main", "/git/commits/c1", "/git/trees/t1"]);
  const second = await library().snapshot();
  assert.deepEqual(github.calls.slice(3), ["/git/ref/heads/main"]);
  assert.deepEqual(second, first);
  assert.equal(second.head, "c1");
  assert.equal(second.tree, "t1");
});

test("a new commit SHA lists its own tree", async () => {
  const github = stubGithub();
  await library().snapshot();
  github.state.head = "c2";
  const moved = await library().snapshot();
  assert.equal(moved.head, "c2");
  assert.equal(moved.tree, "t2");
  assert.deepEqual(
    moved.entries.map((e) => e.path),
    ["articles/a2.md"],
  );
  assert.equal(github.reads(), 4);
  // Moving back to a commit already listed needs no tree request.
  github.state.head = "c1";
  assert.equal((await library().snapshot()).tree, "t1");
  assert.equal(github.reads(), 4);
});

test("a truncated tree is refused every time and never cached", async () => {
  const github = stubGithub();
  github.state.truncated = true;
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      library().snapshot(),
      (error) => error instanceof HttpError && error.status === 413,
    );
  assert.equal(github.reads(), 4);
});

test("cached entries cannot be changed by a caller", async () => {
  stubGithub();
  const snapshot = await library().snapshot();
  assert.throws(() => (snapshot.entries as unknown[]).push({}), TypeError);
  assert.throws(() => {
    (snapshot.entries[0] as { path: string }).path = "articles/x.md";
  }, TypeError);
  assert.equal((await library().snapshot()).entries[0].path, "articles/a1.md");
});

test("concurrent snapshots of one commit share a single tree listing", async () => {
  const github = stubGithub();
  let release!: () => void;
  github.state.gate = new Promise((resolve) => (release = resolve));
  const both = Promise.all([library().snapshot(), library().snapshot()]);
  await vi.waitFor(() => assert.ok(github.calls.includes("/git/commits/c1")));
  release();
  const [a, b] = await both;
  assert.equal(a.entries, b.entries);
  assert.equal(github.reads(), 2);
});

test("a failed load is not cached", async () => {
  await assert.rejects(
    cachedTree("c9", () => Promise.reject(new Error("offline"))),
    /offline/,
  );
  const loaded = await cachedTree("c9", async () => ({ tree: "t9", entries: [] }));
  assert.equal(loaded.tree, "t9");
});
