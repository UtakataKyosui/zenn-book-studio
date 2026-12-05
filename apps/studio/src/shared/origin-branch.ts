/** Articles and book configs: the entries the dashboard lists, one per article or book. */
export const originBranchId = /^(?:articles\/[^/]+\.md|books\/[^/]+\/config\.yaml)$/;

const pageSize = 100;
const maxPages = 10;

type GithubGet = (path: string) => Promise<unknown>;

const array = (value: unknown) => (Array.isArray(value) ? value : []);

interface CommitDetails {
  parents?: { sha?: string }[];
  files?: { filename: string; status: string; previous_filename?: string }[];
}

async function introducingCommit(get: GithubGet, ref: string, path: string) {
  // Share the history budget across renames so a long chain cannot create unbounded requests.
  let remainingPages = maxPages;
  while (remainingPages > 0) {
    const history = `/commits?sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&per_page=${pageSize}`;
    let oldest: { sha?: string } | undefined;
    for (let page = 1; ; page++) {
      if (remainingPages-- === 0) return null;
      const commits = array(await get(`${history}&page=${page}`));
      oldest = commits.at(-1) ?? oldest;
      if (commits.length < pageSize) break;
    }
    if (typeof oldest?.sha !== "string") return null;

    const commit = `/commits/${encodeURIComponent(oldest.sha)}`;
    for (let page = 1; page <= 3000 / pageSize; page++) {
      const details = (await get(`${commit}?per_page=${pageSize}&page=${page}`)) as CommitDetails;
      const files = details?.files ?? [];
      const change = files.find((file) => file.filename === path);
      if (change?.status === "added") return commit;
      if (change) {
        const parent = details.parents?.[0]?.sha;
        if (change.status !== "renamed" || !change.previous_filename || !parent) return null;
        ref = parent;
        path = change.previous_filename;
        break;
      }
      if (files.length < pageSize || page === 3000 / pageSize) return null;
    }
  }
  return null;
}

/**
 * The branch of the PR that first introduced the manuscript, or the open branch for a direct
 * addition. Returns null when the available history cannot establish where the file was added.
 */
export async function originBranch(get: GithubGet, branch: string, id: string) {
  if (!originBranchId.test(id)) throw Error("原稿のパスが正しくありません");
  const commit = await introducingCommit(get, branch, id);
  if (!commit) return null;
  const result = await get(`${commit}/pulls`);
  if (!Array.isArray(result)) return null;
  if (!result.length) return branch;
  const pulls = result as {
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
