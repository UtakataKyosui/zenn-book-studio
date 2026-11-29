import { onTestFinished, test } from "vite-plus/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { githubRepository, openGithubLibrary } from "../src/github.ts";

test("GitHubリポジトリの指定を検証する", () => {
  for (const value of [
    "owner/repo",
    "https://github.com/owner/repo.git",
    "git@github.com:owner/repo.git",
  ]) {
    assert.equal(githubRepository(value), "owner/repo");
  }
  for (const value of [
    "--upload-pack=bad",
    "https://example.com/owner/repo",
    "owner/..",
    "owner/repo/extra",
    "https://token@github.com/owner/repo",
  ]) {
    assert.throws(() => githubRepository(value), /owner\/repo/);
  }
});

test("指定リポジトリを新しいフォルダーへcloneする（ローカル転送で検証）", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-clone-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  const target = join(dir, "target");
  execFileSync("git", ["init", source]);
  const moduleUrl = new URL("../src/github.ts", import.meta.url).href;
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import { openGithubLibrary } from " +
        JSON.stringify(moduleUrl) +
        '; openGithubLibrary("owner/repo", process.argv[1]);',
      target,
    ],
    {
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "url." + source + ".insteadOf",
        GIT_CONFIG_VALUE_0: "https://github.com/owner/repo.git",
      },
      stdio: "pipe",
    },
  );
  assert.equal(
    execFileSync("git", ["-C", target, "config", "--get", "remote.origin.url"], {
      encoding: "utf8",
    }).trim(),
    "https://github.com/owner/repo.git",
  );
  assert.equal(openGithubLibrary("owner/repo", target).root, realpathSync(target));
});

test("既存のGitHub作業コピーはoriginを検証して再利用する", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-github-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", dir]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", "git@github.com:owner/repo.git"]);
  const library = openGithubLibrary("owner/repo", dir);
  assert.equal(library.root, realpathSync(dir));
  library.save("articles/demo.md", "原稿", null);
  assert.equal(openGithubLibrary("OWNER/REPO", dir).read("articles/demo.md"), "原稿");
  assert.throws(() => openGithubLibrary("other/repo", dir), /origin/);
  mkdirSync(join(dir, "nested"));
  assert.throws(() => openGithubLibrary("owner/repo", join(dir, "nested")), /ルート/);
});

test("originのSSH URLとユーザー名付きHTTPSを照合し、ホスト別名は説明する", () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-origin-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", dir]);
  execFileSync("git", [
    "-C",
    dir,
    "remote",
    "add",
    "origin",
    "ssh://git@github.com/owner/repo.git",
  ]);
  for (const url of [
    "ssh://git@github.com/owner/repo.git",
    "https://user@github.com/owner/repo.git",
  ]) {
    execFileSync("git", ["-C", dir, "remote", "set-url", "origin", url]);
    assert.equal(openGithubLibrary("owner/repo", dir).root, realpathSync(dir));
    assert.throws(() => openGithubLibrary("other/repo", dir), /異なります/);
  }
  execFileSync("git", ["-C", dir, "remote", "set-url", "origin", "git@github-work:owner/repo.git"]);
  assert.throws(() => openGithubLibrary("owner/repo", dir), /SSHホスト別名/);
});
