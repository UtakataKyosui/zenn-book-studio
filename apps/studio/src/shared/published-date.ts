import { originBranchId } from "./origin-branch.ts";

const pageSize = 100;
const maxPages = 10;
const maxDetails = 40;

type GithubGet = (path: string) => Promise<unknown>;

const array = (value: unknown) => (Array.isArray(value) ? value : []);

interface HistoryCommit {
  sha?: string;
  commit?: { committer?: { date?: string }; author?: { date?: string } };
}

interface CommitDetails {
  files?: { filename: string; patch?: string }[];
}

const publishedOn = /^\+\s*published:\s*true\s*(?:#.*)?$/m;

/**
 * The commit date on which the manuscript first got `published: true`, going through its history
 * from the oldest commit. Returns null when it was never published or the available history cannot
 * show it. Renames are not followed.
 */
export async function publishedDate(get: GithubGet, branch: string, id: string) {
  if (!originBranchId.test(id)) throw Error("原稿のパスが正しくありません");
  const history = `/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(id)}&per_page=${pageSize}`;
  const commits: HistoryCommit[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const batch = array(await get(`${history}&page=${page}`)) as HistoryCommit[];
    commits.push(...batch);
    if (batch.length < pageSize) break;
    if (page === maxPages) return null;
  }
  for (const entry of commits.reverse().slice(0, maxDetails)) {
    if (typeof entry.sha !== "string") continue;
    const commit = `/commits/${encodeURIComponent(entry.sha)}`;
    for (let page = 1; page <= 3000 / pageSize; page++) {
      const details = (await get(`${commit}?per_page=${pageSize}&page=${page}`)) as CommitDetails;
      const files = details?.files ?? [];
      const change = files.find((file) => file.filename === id);
      if (change) {
        if (change.patch && publishedOn.test(change.patch)) {
          const date = entry.commit?.committer?.date ?? entry.commit?.author?.date;
          return typeof date === "string" ? date : null;
        }
        break;
      }
      if (files.length < pageSize) break;
    }
  }
  return null;
}
