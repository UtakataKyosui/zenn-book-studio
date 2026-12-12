import { HttpError, GithubStore } from "@utakatakyosui/github-content-store";
import type { Snapshot, TreeEntry } from "@utakatakyosui/github-content-store";
import { githubMessages } from "./github-messages.ts";
import { coverPath } from "../shared/book-cover.ts";
import { newImagePath, type ImageExtension } from "../shared/image-upload.ts";
import {
  maxStyleGuideBytes,
  styleGuide,
  styleGuideLink,
  styleGuidePath,
  styleGuideTooLarge,
} from "../shared/style-guide.ts";

export { HttpError };
export type { Snapshot, TreeEntry };

export const manuscriptPath =
  /^(articles\/[a-z0-9][a-z0-9._-]*\.md|books\/[a-z0-9][a-z0-9._-]*\/([a-z0-9_-][a-z0-9._-]*\.md|(?:config|print)\.yaml))$/;
export const slugPattern = /^[a-z0-9][a-z0-9._-]*$/;
/** The writer's PDF design presets. It is read and saved like a manuscript but never listed as one. */
export const printPresetsPath = ".zenn-studio/print-presets.yaml";
const editablePath = (path: string) => manuscriptPath.test(path) || path === printPresetsPath;
export const imagePath =
  /^(?:images\/|books\/[a-z0-9][a-z0-9._-]*\/|articles\/)[a-zA-Z0-9/_.-]+\.(?:png|jpg|jpeg|gif|webp)$/i;

export const maxManuscriptBytes = 4 * 1024 * 1024;

/** A manuscript repository on GitHub: the generic store, limited to Zenn paths, plus Studio's own writes. */
export class GithubLibrary extends GithubStore {
  constructor(token: string, repo: string, branch: string) {
    super({
      token,
      repo,
      branch,
      isListed: (path) => manuscriptPath.test(path),
      isEditable: editablePath,
      maxFileBytes: maxManuscriptBytes,
      userAgent: "zenn-book-studio",
      messages: githubMessages,
    });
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
    const sha = await this.createBlob(bytes);
    await this.push(
      snapshot,
      [{ path, mode: "100644", type: "blob", sha }],
      `studio: update ${path}`,
    );
  }

  /** Adds one image blob under images/, choosing a name that no file in the snapshot uses. */
  async addImage(snapshot: Snapshot, name: string, bytes: Uint8Array, extension: ImageExtension) {
    const taken = new Set(snapshot.entries.map((entry) => entry.path.toLowerCase()));
    const path = newImagePath(name, extension, (candidate) => taken.has(candidate.toLowerCase()));
    const sha = await this.createBlob(bytes);
    await this.push(snapshot, [{ path, mode: "100644", type: "blob", sha }], `studio: add ${path}`);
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
