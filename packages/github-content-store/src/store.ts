import { cachedBlob, hasCachedBlob, prefetchBudget, storeBlob } from "./blob-cache.ts";
import { HttpError } from "./errors.ts";
import { defaultMessages, type Messages } from "./messages.ts";
import { githubErrorResponse, githubGraphql, githubJson, githubRaw } from "./request.ts";
import { cachedTree } from "./tree-cache.ts";
import type { FileChange, Snapshot, TreeEntry } from "./types.ts";

export interface StoreOptions {
  /** A token that can read (and, to write, change) the repository. Pass the user's own token. */
  token: string;
  /** `owner/name`. */
  repo: string;
  /** The branch to read and write. An empty string is for calls that only use {@link GithubStore.api}. */
  branch: string;
  /** Paths {@link GithubStore.files} lists. Defaults to every regular file. */
  isListed?: (path: string) => boolean;
  /** Paths that {@link GithubStore.read} and {@link GithubStore.commit} accept. Defaults to {@link StoreOptions.isListed}. */
  isEditable?: (path: string) => boolean;
  /** The largest file read or written as text. Defaults to 4 MiB. */
  maxFileBytes?: number;
  /** Sent as the `User-Agent` header. GitHub requires one. */
  userAgent?: string;
  /** Replaces any of the {@link Messages}. */
  messages?: Partial<Messages>;
}

export const defaultMaxFileBytes = 4 * 1024 * 1024;

/** Limits of one GraphQL query that downloads blobs in a batch. */
const maxBatchObjects = 50;
const maxBatchBytes = 2 * 1024 * 1024;
/** A Git object ID: SHA-1, or SHA-256 in a repository that uses it. */
const gitObjectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** The ref path of a branch, with each segment encoded. */
const encodeBranch = (branch: string) => branch.split("/").map(encodeURIComponent).join("/");

/** The path that updates a branch's ref. */
export const refPath = (branch: string) => "/git/refs/heads/" + encodeBranch(branch);

/**
 * A branch of a GitHub repository as a content store, using only `fetch`.
 *
 * Reads go through a {@link Snapshot} (the branch head and its recursive tree), and writes are one
 * commit on top of that snapshot. The ref is updated without `force`, so a commit made in the
 * meantime is never overwritten: GitHub rejects the update and the call fails with a 409.
 */
export class GithubStore {
  protected readonly messages: Messages;
  protected readonly maxFileBytes: number;
  private readonly isListed: (path: string) => boolean;
  private readonly isEditable: (path: string) => boolean;
  private readonly userAgent: string;

  protected readonly options: StoreOptions;

  constructor(options: StoreOptions) {
    this.options = options;
    this.messages = { ...defaultMessages, ...options.messages };
    this.maxFileBytes = options.maxFileBytes ?? defaultMaxFileBytes;
    this.isListed = options.isListed ?? (() => true);
    this.isEditable = options.isEditable ?? this.isListed;
    this.userAgent = options.userAgent ?? "github-content-store";
  }

  get repo() {
    return this.options.repo;
  }

  get branch() {
    return this.options.branch;
  }

  private request(method: string, accept: string, body?: unknown): RequestInit {
    return {
      method,
      headers: {
        Authorization: "Bearer " + this.options.token,
        Accept: accept,
        "User-Agent": this.userAgent,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    };
  }

  /** Calls `/repos/{repo}{path}` and returns the parsed JSON. @throws HttpError */
  async api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const result = await githubJson(
      "https://api.github.com/repos/" + this.options.repo + path,
      this.request(method, "application/vnd.github+json", body),
    );
    if (result._tag === "Failure") {
      const error = githubErrorResponse(result.failure, this.messages);
      throw new HttpError(error.status, error.message);
    }
    return result.success as T;
  }

  /** A blob's bytes as GitHub stores them: the raw media type skips the base64 JSON wrapper. */
  private async rawBlob(sha: string) {
    const result = await githubRaw(
      "https://api.github.com/repos/" + this.options.repo + "/git/blobs/" + sha,
      this.request("GET", "application/vnd.github.raw+json"),
    );
    if (result._tag === "Failure") {
      const error = githubErrorResponse(result.failure, this.messages);
      throw new HttpError(error.status, error.message);
    }
    return result.success;
  }

  /** The branch head and its recursive tree. */
  async snapshot(): Promise<Snapshot> {
    const ref = await this.api<{ object: { sha: string } }>(
      "/git/ref/heads/" + encodeBranch(this.options.branch),
    );
    // Commits and trees are content-addressed, so only the ref is read when the branch is unchanged.
    const { tree, entries } = await cachedTree(ref.object.sha, async () => {
      const commit = await this.api<{ tree: { sha: string } }>("/git/commits/" + ref.object.sha);
      const listing = await this.api<{ tree: TreeEntry[]; truncated: boolean }>(
        "/git/trees/" + commit.tree.sha + "?recursive=1",
      );
      // Thrown inside the load, so a truncated listing is never cached.
      if (listing.truncated) throw new HttpError(413, this.messages.repositoryTooLarge);
      return { tree: commit.tree.sha, entries: listing.tree };
    });
    return { head: ref.object.sha, tree, entries };
  }

  /** The listed regular files of the snapshot, sorted. */
  files(snapshot: Snapshot) {
    return snapshot.entries
      .filter((e) => e.type === "blob" && e.mode === "100644" && this.isListed(e.path))
      .map((e) => e.path)
      .sort();
  }

  /** A regular file's bytes. Downloaded once per blob SHA per isolate. */
  async blob(snapshot: Snapshot, path: string) {
    const entry = snapshot.entries.find(
      (e) => e.path === path && e.type === "blob" && e.mode === "100644",
    );
    if (!entry) throw new HttpError(404, this.messages.fileNotFound);
    if ((entry.size ?? 0) > this.maxFileBytes) throw new HttpError(413, this.messages.fileTooLarge);
    return cachedBlob(entry.sha, () => this.rawBlob(entry.sha));
  }

  /**
   * Downloads the blobs of several files in a few GraphQL queries and caches them, so the
   * `read()` and `blob()` calls that follow need no request each. A blob is queried by its SHA,
   * so the content is the snapshot's. Anything not cached here (a failed query, a missing,
   * binary or large blob, or text that does not hash to the SHA) is left to `blob()`, which
   * downloads it alone, and so is everything past the prefetch budget. This never throws.
   */
  async prefetch(snapshot: Snapshot, paths: string[]) {
    const wanted = new Set(paths);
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
        entry.size > this.maxFileBytes ||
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
    const [owner, name] = this.options.repo.split("/");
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
  revision(snapshot: Snapshot, path: string) {
    return snapshot.entries.find((e) => e.path === path && e.type === "blob" && e.mode === "100644")
      ?.sha;
  }

  /** A file as UTF-8 text. @throws HttpError 400 for a path that is not editable, 404, 413 */
  async read(snapshot: Snapshot, path: string) {
    if (!this.isEditable(path)) throw new HttpError(400, this.messages.invalidPath);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await this.blob(snapshot, path),
    );
  }

  /**
   * Commits text changes in one commit on top of `snapshot`.
   *
   * Each change is checked against the snapshot first: a file whose current content differs from
   * `original` (or that exists although `original` is `null`) fails with a 409 before anything is
   * written.
   */
  async commit(snapshot: Snapshot, changes: FileChange[], message: string) {
    await this.checkChanges(snapshot, changes);
    await this.push(snapshot, this.treeEntries(changes), message);
  }

  /** Validates `changes` and compares each with the snapshot, throwing before anything is written. */
  protected async checkChanges(snapshot: Snapshot, changes: FileChange[]) {
    for (const change of changes) {
      if (!this.isEditable(change.path)) throw new HttpError(400, this.messages.invalidPath);
      if (change.source === null && change.original === null)
        throw new HttpError(400, this.messages.deleteNeedsOriginal);
      if (
        change.source !== null &&
        new TextEncoder().encode(change.source).length > this.maxFileBytes
      )
        throw new HttpError(413, this.messages.fileTooLarge);
      const entry = snapshot.entries.find((e) => e.path === change.path);
      if (
        change.original === null
          ? !!entry
          : !entry || (await this.read(snapshot, change.path)) !== change.original
      )
        throw new HttpError(409, this.messages.stale);
    }
  }

  protected treeEntries(changes: FileChange[]) {
    return changes.map((c) =>
      c.source === null
        ? { path: c.path, mode: "100644", type: "blob", sha: null }
        : { path: c.path, mode: "100644", type: "blob", content: c.source },
    );
  }

  /** Uploads bytes as a blob and returns its SHA, for use in a later {@link push}. */
  async createBlob(bytes: Uint8Array) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const blob = await this.api<{ sha: string }>("/git/blobs", "POST", {
      content: btoa(binary),
      encoding: "base64",
    });
    return blob.sha;
  }

  /** Builds a commit with `entries` on top of `snapshot` without moving any ref, and returns its SHA. */
  async createCommit(snapshot: Snapshot, entries: object[], message: string) {
    const tree = await this.api<{ sha: string }>("/git/trees", "POST", {
      base_tree: snapshot.tree,
      tree: entries,
    });
    const commit = await this.api<{ sha: string }>("/git/commits", "POST", {
      message,
      tree: tree.sha,
      parents: [snapshot.head],
    });
    return commit.sha;
  }

  /** Commits `entries` (tree entries of the Git data API) and moves the branch to the commit. */
  async push(snapshot: Snapshot, entries: object[], message: string) {
    const sha = await this.createCommit(snapshot, entries, message);
    // No force: a concurrent commit must never be overwritten.
    await this.api(refPath(this.options.branch), "PATCH", { sha, force: false });
    return sha;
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
