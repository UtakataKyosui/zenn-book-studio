import { cachedBlob } from "./blob-cache.ts";
import { cachedTree } from "./tree-cache.ts";
import { githubJson, githubErrorResponse, githubRaw } from "./github-request.ts";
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
