import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, realpath } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLibrary, type Library } from "@utakatakyosui/zenn-book-core";
import { githubRepository, openGithubLibrary } from "@utakatakyosui/zenn-book-core/github";
import { repositoryChoices, type GithubRepositoryInfo } from "../shared/repositories.ts";
import { branchPage, validBranch } from "../shared/repository-branches.ts";

const exec = promisify(execFile);
function currentBranch(root: string) {
  return new Promise<string | null>((resolve) =>
    execFile("git", ["-C", root, "symbolic-ref", "--short", "HEAD"], (error, stdout) =>
      resolve(error ? null : String(stdout).trim()),
    ),
  );
}
async function gh(args: string[]) {
  try {
    return (
      await exec("gh", args, {
        maxBuffer: 8 * 1024 * 1024,
        timeout: 120_000,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" },
      })
    ).stdout;
  } catch {
    throw Error(
      "GitHub CLI（gh）が必要です。ターミナルで gh auth login を実行してから、もう一度お試しください。",
    );
  }
}

export function localWorkspace(
  initial: Library,
  onSwitch: (library: Library) => Promise<void>,
  options: {
    directory?: string;
    runGh?: typeof gh;
    /** How an MCP client starts Studio's MCP server for a manuscript root. */
    mcpServer?: (root: string) => { command: string; args: string[] };
  } = {},
) {
  const runGh = options.runGh ?? gh;
  const directory =
    options.directory ?? join(homedir(), ".cache", "zenn-book-studio", "repositories");
  let library = initial;
  let repo: string | null = null;
  let branch: string | null = null;
  let switching = false;
  return {
    get library() {
      return library;
    },
    session() {
      return {
        online: false,
        local: true,
        login: "ローカル",
        repo: repo ?? library.root,
        branch,
        ...(options.mcpServer ? { mcp: options.mcpServer(library.root) } : {}),
      };
    },
    async repositories(page: number) {
      const raw = JSON.parse(
        await runGh(["api", `user/repos?per_page=100&sort=pushed&page=${page}`]),
      ) as GithubRepositoryInfo[];
      return {
        repositories: repositoryChoices(raw),
        nextPage: raw.length === 100 ? page + 1 : null,
      };
    },
    async branches(value: string, page: number) {
      const name = githubRepository(value);
      return branchPage(
        JSON.parse(await runGh(["api", `repos/${name}/branches?per_page=100&page=${page}`])),
        page,
      );
    },
    async select(value: string, selectedBranch = "") {
      const name = githubRepository(value);
      const requested = selectedBranch.trim();
      if (requested && !validBranch(requested)) throw Error("ブランチ名を確認してください");
      if (switching) throw Error("リポジトリを切り替え中です");
      switching = true;
      try {
        const target = requested
          ? join(directory, ".branches", name, createHash("sha256").update(requested).digest("hex"))
          : join(directory, name);
        await mkdir(dirname(target), { recursive: true });
        if (!existsSync(target))
          await runGh([
            "repo",
            "clone",
            name,
            target,
            ...(requested ? ["--", "--branch", requested, "--single-branch"] : []),
          ]);
        // Existing worktrees must belong to the requested repository. Never pull or reset edits.
        const next = openGithubLibrary(name, await realpath(target));
        // A detached HEAD (a checked-out tag or commit) still opens when no branch was requested.
        const actualBranch = await currentBranch(next.root);
        if (requested && actualBranch !== requested)
          throw Error(
            "作業コピーのブランチが変更されています。既存の編集を保護するため切り替えを中止しました",
          );
        await onSwitch(next);
        library = openLibrary(next.root);
        repo = name;
        branch = actualBranch;
      } finally {
        switching = false;
      }
    },
  };
}
export type LocalWorkspace = ReturnType<typeof localWorkspace>;
