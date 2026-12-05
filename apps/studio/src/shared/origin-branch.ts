/** Articles and book configs: the entries the dashboard lists, one per article or book. */
export const originBranchId = /^(?:articles\/[^/]+\.md|books\/[^/]+\/config\.yaml)$/;

const pageSize = 100;
const maxPages = 10;

type GithubGet = (path: string) => Promise<unknown>;

const array = (value: unknown) => (Array.isArray(value) ? value : []);

/**
 * The branch of the pull request that first brought `id` into `branch`, or null for a direct
 * commit and when GitHub has no pull request for that commit. `get` takes a repository-relative path.
 */
export async function originBranch(get: GithubGet, branch: string, id: string) {
  if (!originBranchId.test(id)) throw Error("原稿のパスが正しくありません");
  const base = `/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(id)}&per_page=${pageSize}`;
  let oldest: unknown;
  for (let page = 1; ; page++) {
    // A file with more history than we read has no known first commit.
    if (page > maxPages) return null;
    const commits = array(await get(`${base}&page=${page}`));
    if (commits.length) oldest = commits.at(-1);
    if (commits.length < pageSize) break;
  }
  const sha = (oldest as { sha?: unknown } | undefined)?.sha;
  if (typeof sha !== "string") return null;
  const pulls = array(await get(`/commits/${encodeURIComponent(sha)}/pulls`)) as {
    head?: { ref?: unknown };
    merged_at?: unknown;
  }[];
  // GitHub does not order the pull requests; the earliest merge is the one that brought the commit in.
  const pull =
    pulls
      .filter((entry) => typeof entry.merged_at === "string")
      .sort((a, b) => (a.merged_at as string).localeCompare(b.merged_at as string))[0] ?? pulls[0];
  const ref = pull?.head?.ref;
  return typeof ref === "string" && ref ? ref : null;
}
