import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, realpath } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { openLibrary, type Library } from "@utakatakyosui/zenn-book-core";
import { githubRepository, openGithubLibrary } from "@utakatakyosui/zenn-book-core/github";
import { repositoryChoices, type GithubRepositoryInfo } from "../shared/repositories.ts";

const exec = promisify(execFile);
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
  } = {},
) {
  const runGh = options.runGh ?? gh;
  const directory =
    options.directory ?? join(homedir(), ".cache", "zenn-book-studio", "repositories");
  let library = initial;
  let repo: string | null = null;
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
        branch: null,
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
    async select(value: string) {
      const name = githubRepository(value);
      if (switching) throw Error("リポジトリを切り替え中です");
      switching = true;
      try {
        const target = join(directory, name);
        await mkdir(dirname(target), { recursive: true });
        if (!existsSync(target)) await runGh(["repo", "clone", name, target]);
        // Existing worktrees must belong to the requested repository. Never pull or reset edits.
        const next = openGithubLibrary(name, await realpath(target));
        await onSwitch(next);
        library = openLibrary(next.root);
        repo = name;
      } finally {
        switching = false;
      }
    },
  };
}
export type LocalWorkspace = ReturnType<typeof localWorkspace>;
