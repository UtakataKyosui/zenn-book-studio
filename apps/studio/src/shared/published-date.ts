import { originBranchId } from "./origin-branch.ts";
import { publicationStatus } from "./publication-status.ts";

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

/** The manuscript as of a commit, to read its frontmatter rather than any line of its diff. */
async function sourceAt(get: GithubGet, sha: string, id: string) {
  const file = (await get(
    `/contents/${id.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`,
  )) as {
    content?: unknown;
    encoding?: unknown;
  } | null;
  if (typeof file?.content !== "string" || file.encoding !== "base64") return null;
  const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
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
          // The patch may only add a `published: true` example to the body; the setting decides.
          const source = await sourceAt(get, entry.sha, id);
          if (source !== null && (await publicationStatus([id], () => source))[id] === true) {
            const date = entry.commit?.committer?.date ?? entry.commit?.author?.date;
            return typeof date === "string" ? date : null;
          }
        }
        break;
      }
      if (files.length < pageSize) break;
    }
  }
  return null;
}
