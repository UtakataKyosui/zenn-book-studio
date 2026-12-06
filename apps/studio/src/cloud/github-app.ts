import { HttpError } from "./github.ts";
import { githubJson, githubErrorResponse } from "./github-request.ts";
import type { CloudEnv } from "./auth.ts";
import type { GithubRepositoryInfo } from "../shared/repositories.ts";

const maxInstallationPages = 3;
const maxRepositoryPages = 10;
const malformed = "GitHubのリポジトリ一覧の形式が正しくありません。再読み込みしてください";

/** Where the writer picks which repositories the GitHub App may touch. */
export function installUrl(env: CloudEnv) {
  const slug = env.GITHUB_APP_SLUG?.trim();
  return slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : null;
}

async function list(token: string, path: string): Promise<Record<string, unknown>> {
  const result = await githubJson("https://api.github.com" + path, {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "User-Agent": "zenn-book-studio",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    redirect: "manual",
  });
  if (result._tag === "Failure") {
    const error = githubErrorResponse(result.failure);
    throw new HttpError(error.status, error.message);
  }
  if (!result.success || typeof result.success !== "object") throw new HttpError(502, malformed);
  return result.success as Record<string, unknown>;
}

function items(data: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = data[key];
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== "object"))
    throw new HttpError(502, malformed);
  return value as Record<string, unknown>[];
}

/**
 * Repositories the signed-in user can reach through an installation of the GitHub App,
 * most recently pushed first. Repositories the App was not installed on never appear.
 */
export async function installationRepositories(token: string): Promise<GithubRepositoryInfo[]> {
  const installations: number[] = [];
  for (let page = 1; page <= maxInstallationPages; page++) {
    const found = items(
      await list(token, `/user/installations?per_page=100&page=${page}`),
      "installations",
    );
    for (const installation of found) {
      if (typeof installation.id !== "number") throw new HttpError(502, malformed);
      installations.push(installation.id);
    }
    if (found.length < 100) break;
  }
  const groups = await Promise.all(
    installations.map(async (id) => {
      const repos: Record<string, unknown>[] = [];
      for (let page = 1; page <= maxRepositoryPages; page++) {
        const found = items(
          await list(token, `/user/installations/${id}/repositories?per_page=100&page=${page}`),
          "repositories",
        );
        repos.push(...found);
        if (found.length < 100) break;
      }
      return repos;
    }),
  );
  const unique = new Map<string, Record<string, unknown>>();
  for (const repo of groups.flat()) {
    if (typeof repo.full_name !== "string") throw new HttpError(502, malformed);
    unique.set(repo.full_name.toLowerCase(), repo);
  }
  const pushed = (repo: Record<string, unknown>) =>
    typeof repo.pushed_at === "string" ? repo.pushed_at : "";
  return [...unique.values()]
    .sort((a, b) => pushed(b).localeCompare(pushed(a)))
    .map((repo) => repo as unknown as GithubRepositoryInfo);
}
