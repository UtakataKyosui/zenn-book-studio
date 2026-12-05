import { test, onTestFinished } from "vite-plus/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { localWorkspace } from "../../src/server/workspace.ts";

test("ローカルのリポジトリ一覧は書き込み可能なものだけ返し、ページを維持する", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-choices-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const raw = Array.from({ length: 100 }, (_, index) => ({
    full_name: `author/repo-${index}`,
    private: true,
    description: "原稿",
    default_branch: "main",
    archived: index === 0,
    permissions: { push: index !== 1 },
  }));
  const workspace = localWorkspace(openLibrary(root), async () => {}, {
    runGh: async (args) => {
      assert.deepEqual(args, ["api", "user/repos?per_page=100&sort=pushed&page=2"]);
      return JSON.stringify(raw);
    },
  });
  const result = await workspace.repositories(2);
  assert.equal(result.repositories.length, 98);
  assert.equal(result.nextPage, 3);
  assert.equal(result.repositories[0].fullName, "author/repo-2");
});

test("ローカルの切り替えは既存作業コピーを上書きせず、失敗時は元の原稿を保持する", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-workspace-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const target = join(root, "cache/author/zenn");
  mkdirSync(target, { recursive: true });
  execFileSync("git", ["init", target]);
  execFileSync("git", [
    "-C",
    target,
    "remote",
    "add",
    "origin",
    "https://github.com/author/zenn.git",
  ]);
  const existing = openLibrary(target);
  existing.save("articles/draft.md", "未コミットの原稿", null);
  const initial = openLibrary(root);
  let switched = "";
  const workspace = localWorkspace(
    initial,
    async (next) => {
      switched = next.root;
    },
    {
      directory: join(root, "cache"),
      runGh: async () => {
        throw Error("既存コピーではghを呼ばない");
      },
    },
  );
  await assert.rejects(workspace.select("../invalid"));
  assert.equal(workspace.library, initial);
  await workspace.select("author/zenn");
  assert.equal(workspace.library.root, switched);
  assert.equal(workspace.library.read("articles/draft.md"), "未コミットの原稿");
  assert.equal(workspace.session().repo, "author/zenn");
  await assert.rejects(workspace.select("author/missing"));
  assert.equal(workspace.session().repo, "author/zenn");
});

test("remote branches use separate local copies and preserve edits when switching back", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-branches-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  let clones = 0;
  const workspace = localWorkspace(openLibrary(root), async () => {}, {
    directory: join(root, "cache"),
    runGh: async (args) => {
      if (args[0] === "api") {
        assert.equal(args[1], "repos/author/zenn/branches?per_page=100&page=2");
        return JSON.stringify([{ name: "feature/draft" }]);
      }
      assert.deepEqual(args.slice(0, 3), ["repo", "clone", "author/zenn"]);
      const target = args[3];
      const branch = args[6];
      assert.deepEqual(args.slice(4), ["--", "--branch", branch, "--single-branch"]);
      execFileSync("git", ["init", "--initial-branch", branch, target]);
      execFileSync("git", [
        "-C",
        target,
        "remote",
        "add",
        "origin",
        "https://github.com/author/zenn.git",
      ]);
      openLibrary(target).save("articles/draft.md", branch, null);
      clones++;
      return "";
    },
  });
  assert.deepEqual(await workspace.branches("author/zenn", 2), {
    branches: ["feature/draft"],
    nextPage: null,
  });
  await workspace.select("author/zenn", "feature/draft");
  const first = workspace.library.root;
  workspace.library.save("articles/draft.md", "未コミットの変更", "feature/draft");
  await workspace.select("author/zenn", "main");
  assert.notEqual(workspace.library.root, first);
  assert.equal(workspace.library.read("articles/draft.md"), "main");
  await workspace.select("author/zenn", "feature/draft");
  assert.equal(workspace.library.root, first);
  assert.equal(workspace.library.read("articles/draft.md"), "未コミットの変更");
  assert.equal(workspace.session().branch, "feature/draft");
  assert.equal(clones, 2);
  await assert.rejects(workspace.select("author/zenn", "--force"));
});

test("ローカルでも記事を追加したプルリクエストのブランチを GitHub から調べる", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-origin-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const calls: string[] = [];
  const workspace = localWorkspace(openLibrary(root), async () => {}, {
    directory: join(root, "cache"),
    runGh: async (args) => {
      if (args[0] === "repo") {
        execFileSync("git", ["init", "--initial-branch", "main", args[3]]);
        execFileSync("git", [
          "-C",
          args[3],
          "remote",
          "add",
          "origin",
          "https://github.com/author/zenn.git",
        ]);
        return "";
      }
      calls.push(args[1]);
      return JSON.stringify(
        args[1].includes("/pulls")
          ? [{ head: { ref: "article/new-post" }, merged_at: "2026-12-01T00:00:00Z" }]
          : args[1].includes("/commits/added?")
            ? { files: [{ filename: "articles/new-post.md", status: "added" }] }
            : [{ sha: "added" }],
      );
    },
  });
  assert.equal(await workspace.originBranch("articles/new-post.md"), null);
  assert.deepEqual(calls, []);
  await workspace.select("author/zenn");
  assert.equal(await workspace.originBranch("articles/new-post.md"), "article/new-post");
  assert.deepEqual(calls, [
    "repos/author/zenn/commits?sha=main&path=articles%2Fnew-post.md&per_page=100&page=1",
    "repos/author/zenn/commits/added?per_page=100&page=1",
    "repos/author/zenn/commits/added/pulls",
  ]);
});

test("ローカルのセッションは開いている原稿ディレクトリ用のMCPサーバーの起動方法を返す", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-mcp-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const library = openLibrary(root);
  const workspace = localWorkspace(library, async () => {}, {
    mcpServer: (manuscripts) => ({ command: "node", args: ["cli.mjs", "mcp", manuscripts] }),
  });
  assert.deepEqual(workspace.session().mcp, {
    command: "node",
    args: ["cli.mjs", "mcp", library.root],
  });
  assert.equal(localWorkspace(library, async () => {}).session().mcp, undefined);
});

test.each([
  ["", "main"],
  ["book/base#draft", "book/base%23draft"],
  ["book/base%draft", "book/base%25draft"],
])("ローカルで作成元 %s から新しいブランチを作って開く", async (base, encodedBase) => {
  const root = mkdtempSync(join(tmpdir(), "studio-new-branch-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const calls: string[][] = [];
  const workspace = localWorkspace(openLibrary(root), async () => {}, {
    directory: join(root, "cache"),
    runGh: async (args) => {
      calls.push(args);
      if (args[1] === "repos/author/zenn") return JSON.stringify({ default_branch: "main" });
      if (args[1] === "repos/author/zenn/git/ref/heads/" + encodedBase)
        return JSON.stringify({ object: { sha: "base-sha" } });
      if (args[0] === "api") return "{}";
      const target = args[3];
      execFileSync("git", ["init", "--initial-branch", args[6], target]);
      execFileSync("git", [
        "-C",
        target,
        "remote",
        "add",
        "origin",
        "https://github.com/author/zenn.git",
      ]);
      return "";
    },
  });
  await assert.rejects(
    workspace.select("author/zenn", "feature/x", { base: "" }),
    /article\/ か book\//,
  );
  assert.equal(calls.length, 0);
  await workspace.select("author/zenn", "article/my-first-post", { base });
  const offset = base ? 0 : 1;
  assert.equal(calls[offset][1], "repos/author/zenn/git/ref/heads/" + encodedBase);
  assert.deepEqual(calls[offset + 1], [
    "api",
    "--method",
    "POST",
    "repos/author/zenn/git/refs",
    "-f",
    "ref=refs/heads/article/my-first-post",
    "-f",
    "sha=base-sha",
  ]);
  assert.deepEqual(calls[offset + 2].slice(0, 3), ["repo", "clone", "author/zenn"]);
  assert.equal(workspace.session().branch, "article/my-first-post");
});
