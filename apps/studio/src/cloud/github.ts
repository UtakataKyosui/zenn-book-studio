import { cachedBlob, hasCachedBlob, prefetchBudget, storeBlob } from "./blob-cache.ts";
import { cachedTree } from "./tree-cache.ts";
import { githubJson, githubErrorResponse, githubGraphql, githubRaw } from "./github-request.ts";
import { coverPath, coverBase64 } from "../shared/book-cover.ts";
import { newImagePath, type ImageExtension } from "../shared/image-upload.ts";
import {
  maxStyleGuideBytes,
  styleGuide,
  styleGuideLink,
  styleGuidePath,
  styleGuideTooLarge,
} from "../shared/style-guide.ts";
export const manuscriptPath =
  /^(articles\/[a-z0-9][a-z0-9._-]*\.md|books\/[a-z0-9][a-z0-9._-]*\/([a-z0-9_-][a-z0-9._-]*\.md|(?:config|print)\.yaml))$/;
export const slugPattern = /^[a-z0-9][a-z0-9._-]*$/;
/** The writer's PDF design presets. It is read and saved like a manuscript but never listed as one. */
export const printPresetsPath = ".zenn-studio/print-presets.yaml";
const editablePath = (path: string) => manuscriptPath.test(path) || path === printPresetsPath;
export const imagePath =
  /^(?:images\/|books\/[a-z0-9][a-z0-9._-]*\/|articles\/)[a-zA-Z0-9/_.-]+\.(?:png|jpg|jpeg|gif|webp)$/i;

export const maxManuscriptBytes = 4 * 1024 * 1024;

/** Limits of one GraphQL query that downloads blobs in a batch. */
const maxBatchObjects = 50;
const maxBatchBytes = 2 * 1024 * 1024;
/** A Git object ID: SHA-1, or SHA-256 in a repository that uses it. */
const gitObjectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface TreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}
export interface Snapshot {
  head: string;
  tree: string;
  /** Shared with other requests through the tree cache, so it is frozen. */
  entries: readonly Readonly<TreeEntry>[];
}

export class GithubLibrary {
  constructor(
    private token: string,
    private repo: string,
    private branch: string,
  ) {}

  private request(method: string, accept: string, body?: unknown): RequestInit {
    return {
      method,
      headers: {
        Authorization: "Bearer " + this.token,
        Accept: accept,
        "User-Agent": "zenn-book-studio",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    };
  }

  async api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const result = await githubJson(
      "https://api.github.com/repos/" + this.repo + path,
      this.request(method, "application/vnd.github+json", body),
    );
    if (result._tag === "Failure") {
      const error = githubErrorResponse(result.failure);
      throw new HttpError(error.status, error.message);
    }
    return result.success as T;
  }

  /** A blob's bytes as GitHub stores them: the raw media type skips the base64 JSON wrapper. */
  private async rawBlob(sha: string) {
    const result = await githubRaw(
      "https://api.github.com/repos/" + this.repo + "/git/blobs/" + sha,
      this.request("GET", "application/vnd.github.raw+json"),
    );
    if (result._tag === "Failure") {
      const error = githubErrorResponse(result.failure);
      throw new HttpError(error.status, error.message);
    }
    return result.success;
  }

  async snapshot(): Promise<Snapshot> {
    const ref = await this.api<{ object: { sha: string } }>(
      "/git/ref/heads/" + this.branch.split("/").map(encodeURIComponent).join("/"),
    );
    // Commits and trees are content-addressed, so only the ref is read when the branch is unchanged.
    const { tree, entries } = await cachedTree(ref.object.sha, async () => {
      const commit = await this.api<{ tree: { sha: string } }>("/git/commits/" + ref.object.sha);
      const listing = await this.api<{ tree: TreeEntry[]; truncated: boolean }>(
        "/git/trees/" + commit.tree.sha + "?recursive=1",
      );
      // Thrown inside the load, so a truncated listing is never cached.
      if (listing.truncated) throw new HttpError(413, "原稿リポジトリが大きすぎます");
      return { tree: commit.tree.sha, entries: listing.tree };
    });
    return { head: ref.object.sha, tree, entries };
  }

  files(snapshot: Snapshot) {
    return snapshot.entries
      .filter((e) => e.type === "blob" && e.mode === "100644" && manuscriptPath.test(e.path))
      .map((e) => e.path)
      .sort();
  }

  async blob(snapshot: Snapshot, id: string) {
    const entry = snapshot.entries.find(
      (e) => e.path === id && e.type === "blob" && e.mode === "100644",
    );
    if (!entry) throw new HttpError(404, "ファイルが見つかりません");
    if ((entry.size ?? 0) > maxManuscriptBytes) throw new HttpError(413, "ファイルが大きすぎます");
    return cachedBlob(entry.sha, () => this.rawBlob(entry.sha));
  }

  /**
   * Downloads the blobs of several files in a few GraphQL queries and caches them, so the
   * `read()` and `blob()` calls that follow need no request each. A blob is queried by its SHA,
   * so the content is the snapshot's. Anything not cached here (a failed query, a missing,
   * binary or large blob, or text that does not hash to the SHA) is left to `blob()`, which
   * downloads it alone, and so is everything past {@link prefetchBudget} bytes. This never throws.
   */
  async prefetch(snapshot: Snapshot, ids: string[]) {
    const wanted = new Set(ids);
    const queued = new Set<string>();
    const batches: Readonly<TreeEntry>[][] = [];
    let batch: Readonly<TreeEntry>[] = [];
    let bytes = 0;
    // The blobs are only read after every batch has arrived, so more than the cache keeps would
    // evict the first ones and download them twice; past the budget, `blob()` reads them alone.
    let total = 0;
    for (const entry of snapshot.entries) {
      if (
        !wanted.has(entry.path) ||
        entry.type !== "blob" ||
        entry.mode !== "100644" ||
        entry.size === undefined ||
        entry.size > maxManuscriptBytes ||
        !gitObjectId.test(entry.sha) ||
        queued.has(entry.sha) ||
        hasCachedBlob(entry.sha) ||
        total + entry.size > prefetchBudget
      )
        continue;
      queued.add(entry.sha);
      total += entry.size;
      if (batch.length && (batch.length >= maxBatchObjects || bytes + entry.size > maxBatchBytes)) {
        batches.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(entry);
      bytes += entry.size;
    }
    if (batch.length) batches.push(batch);
    await Promise.all(batches.map((entries) => this.prefetchBatch(entries)));
  }

  private async prefetchBatch(entries: Readonly<TreeEntry>[]) {
    const [owner, name] = this.repo.split("/");
    const variables: Record<string, string> = { owner: owner!, name: name! };
    const fields = entries.map((entry, index) => {
      variables["o" + index] = entry.sha;
      return `f${index}: object(oid: $o${index}) { ... on Blob { text isBinary byteSize } }`;
    });
    const parameters = ["$owner: String!", "$name: String!"].concat(
      entries.map((_, index) => `$o${index}: GitObjectID!`),
    );
    const query = `query(${parameters.join(", ")}) { repository(owner: $owner, name: $name) { ${fields.join(" ")} } }`;
    const result = await githubGraphql(
      this.request("POST", "application/vnd.github+json", { query, variables }),
    );
    if (result._tag === "Failure") return;
    const repository = result.success?.repository;
    if (typeof repository !== "object" || repository === null) return;
    await Promise.all(
      entries.map(async (entry, index) => {
        const blob = (repository as Record<string, unknown>)["f" + index] as {
          text?: unknown;
          isBinary?: unknown;
          byteSize?: unknown;
        } | null;
        // GitHub sends null text for a large blob, and its text need not be the exact bytes
        // (invalid UTF-8, for one), so only text that hashes to the blob's SHA is kept.
        if (!blob || blob.isBinary !== false || typeof blob.text !== "string") return;
        if (blob.byteSize !== entry.size) return;
        const bytes = new TextEncoder().encode(blob.text);
        if (bytes.byteLength !== entry.size || !(await isBlob(entry.sha, bytes))) return;
        storeBlob(entry.sha, bytes);
      }),
    );
  }

  /** The blob SHA of a file in the snapshot: a version tag that changes whenever its content does. */
  revision(snapshot: Snapshot, id: string) {
    return snapshot.entries.find((e) => e.path === id && e.type === "blob" && e.mode === "100644")
      ?.sha;
  }

  async read(snapshot: Snapshot, id: string) {
    if (!editablePath(id)) throw new HttpError(400, "原稿のパスが正しくありません");
    return new TextDecoder("utf-8", { fatal: true }).decode(await this.blob(snapshot, id));
  }

  async commit(
    snapshot: Snapshot,
    changes: { path: string; source: string | null; original: string | null }[],
    message: string,
  ) {
    for (const change of changes) {
      if (!editablePath(change.path)) throw new HttpError(400, "原稿のパスが正しくありません");
      if (change.source === null && change.original === null)
        throw new HttpError(400, "削除前の原稿が必要です");
      if (
        change.source !== null &&
        new TextEncoder().encode(change.source).length > maxManuscriptBytes
      )
        throw new HttpError(413, "ファイルが大きすぎます");
      const entry = snapshot.entries.find((e) => e.path === change.path);
      if (
        change.original === null
          ? !!entry
          : !entry || (await this.read(snapshot, change.path)) !== change.original
      )
        throw new HttpError(409, "原稿が更新されています。再読込してください");
    }
    await this.push(
      snapshot,
      changes.map((c) =>
        c.source === null
          ? { path: c.path, mode: "100644", type: "blob", sha: null }
          : { path: c.path, mode: "100644", type: "blob", content: c.source },
      ),
      message,
    );
  }

  /** Writes one PNG blob, then updates the selected branch without forcing its ref. */
  async updateCover(snapshot: Snapshot, book: string, bytes: Uint8Array, original: string | null) {
    const path = coverPath(book);
    if (
      !snapshot.entries.some(
        (entry) =>
          entry.path === `books/${book}/config.yaml` &&
          entry.type === "blob" &&
          entry.mode === "100644",
      )
    )
      throw new HttpError(404, "本が見つかりません");
    const existing = snapshot.entries.find((entry) => entry.path === path);
    if (existing && (existing.mode !== "100644" || existing.type !== "blob"))
      throw new HttpError(409, "リンクやフォルダーを表紙として上書きできません");
    if ((existing?.sha ?? null) !== original)
      throw new HttpError(409, "表紙が更新されています。再読み込みしてください");
    const blob = await this.api<{ sha: string }>("/git/blobs", "POST", {
      content: coverBase64(bytes),
      encoding: "base64",
    });
    await this.push(
      snapshot,
      [{ path, mode: "100644", type: "blob", sha: blob.sha }],
      `studio: update ${path}`,
    );
  }

  /** Adds one image blob under images/, choosing a name that no file in the snapshot uses. */
  async addImage(snapshot: Snapshot, name: string, bytes: Uint8Array, extension: ImageExtension) {
    const taken = new Set(snapshot.entries.map((entry) => entry.path.toLowerCase()));
    const path = newImagePath(name, extension, (candidate) => taken.has(candidate.toLowerCase()));
    const blob = await this.api<{ sha: string }>("/git/blobs", "POST", {
      content: coverBase64(bytes),
      encoding: "base64",
    });
    await this.push(
      snapshot,
      [{ path, mode: "100644", type: "blob", sha: blob.sha }],
      `studio: add ${path}`,
    );
    return "/" + path;
  }

  /** Moves every file of a book by re-pointing its blobs, so no content is downloaded. */
  async renameBook(snapshot: Snapshot, from: string, to: string) {
    const prefix = "books/" + from + "/";
    const moved = snapshot.entries.filter((e) => e.path.startsWith(prefix) && e.type !== "tree");
    if (moved.length === 0) throw new HttpError(404, "本が見つかりません");
    if (moved.some((e) => e.type !== "blob" || e.mode === "120000"))
      throw new HttpError(409, "リンクを含む本のIDは変更できません");
    if (
      snapshot.entries.some(
        (e) => e.path === "books/" + to || e.path.startsWith("books/" + to + "/"),
      )
    )
      throw new HttpError(409, "同じIDの本が既にあります");
    await this.push(
      snapshot,
      moved.flatMap((e) => [
        { path: e.path, mode: e.mode, type: "blob", sha: null },
        {
          path: "books/" + to + "/" + e.path.slice(prefix.length),
          mode: e.mode,
          type: "blob",
          sha: e.sha,
        },
      ]),
      "studio: rename book " + from + " to " + to,
    );
  }

  private async push(snapshot: Snapshot, entries: object[], message: string) {
    const tree = await this.api<{ sha: string }>("/git/trees", "POST", {
      base_tree: snapshot.tree,
      tree: entries,
    });
    const commit = await this.api<{ sha: string }>("/git/commits", "POST", {
      message,
      tree: tree.sha,
      parents: [snapshot.head],
    });
    // No force: a concurrent commit must never be overwritten.
    await this.api(
      "/git/refs/heads/" + this.branch.split("/").map(encodeURIComponent).join("/"),
      "PATCH",
      { sha: commit.sha, force: false },
    );
  }
}

/** Whether the bytes are the Git blob with this SHA: the hash of a `blob <size>\0` header and the bytes. */
async function isBlob(sha: string, bytes: Uint8Array<ArrayBuffer>) {
  const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const object = new Uint8Array(header.byteLength + bytes.byteLength);
  object.set(header);
  object.set(bytes, header.byteLength);
  try {
    const digest = await crypto.subtle.digest(sha.length === 64 ? "SHA-256" : "SHA-1", object);
    return (
      Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") === sha
    );
  } catch {
    return false;
  }
}

/** Reads the style guide from the snapshot's tree, so a missing file is not confused with a missing branch. */
export async function readStyleGuide(library: GithubLibrary, snapshot: Snapshot) {
  const entry = snapshot.entries.find((e) => e.path === styleGuidePath);
  if (!entry || entry.type !== "blob") return null;
  if (entry.mode === "120000") throw new HttpError(400, styleGuideLink);
  if (entry.mode !== "100644") return null;
  if ((entry.size ?? 0) > maxStyleGuideBytes) throw new HttpError(413, styleGuideTooLarge);
  const bytes = await library.blob(snapshot, styleGuidePath);
  try {
    return styleGuide(bytes);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : String(error));
  }
}
