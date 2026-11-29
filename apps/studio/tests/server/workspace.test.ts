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
