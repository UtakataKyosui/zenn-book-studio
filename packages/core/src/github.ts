import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { openLibrary } from "./index.ts";

export function githubRepository(value: string): string {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/.exec(
      value,
    );
  if (!match || [".", ".."].includes(match[2]))
    throw Error("GitHubリポジトリを owner/repo で指定してください");
  return match[1] + "/" + match[2];
}

// Git uses the user's credential helper or SSH agent; credentials are never stored here.
function originRepository(value: string): string {
  const match =
    /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+)$/.exec(value);
  try {
    return githubRepository(match ? match[1] : value);
  } catch {
    throw Error(
      "originのGitHubリポジトリを確認できません。SSHホスト別名には対応していません。github.com を使うURLを指定してください",
    );
  }
}

export function openGithubLibrary(repository: string, directory?: string) {
  const repo = githubRepository(repository);
  const target = resolve(directory || repo.split("/")[1]);
  const git = (args: string[]) =>
    execFileSync("git", args, {
      encoding: "utf8",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trim();
  if (existsSync(target)) {
    const root = git(["-C", target, "rev-parse", "--show-toplevel"]);
    if (realpathSync(root) !== realpathSync(target))
      throw Error("取得先はGitリポジトリのルートを指定してください");
    const remote = originRepository(git(["-C", target, "remote", "get-url", "origin"]));
    if (remote.toLowerCase() !== repo.toLowerCase())
      throw Error("取得先のoriginが指定したGitHubリポジトリと異なります");
  } else {
    const url = repository.startsWith("git@")
      ? "git@github.com:" + repo + ".git"
      : "https://github.com/" + repo + ".git";
    execFileSync("git", ["clone", "--", url, target], {
      stdio: "inherit",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  }
  return openLibrary(target);
}
