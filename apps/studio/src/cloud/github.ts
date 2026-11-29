export const manuscriptPath =
  /^(articles\/[a-z0-9][a-z0-9._-]*\.md|books\/[a-z0-9][a-z0-9._-]*\/([a-z0-9][a-z0-9._-]*\.md|(?:config|print)\.yaml))$/;
export const slugPattern = /^[a-z0-9][a-z0-9._-]*$/;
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

interface TreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}
export interface Snapshot {
  head: string;
  tree: string;
  entries: TreeEntry[];
}

export class GithubLibrary {
  constructor(
    private token: string,
    private repo: string,
    private branch: string,
  ) {}

  async api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch("https://api.github.com/repos/" + this.repo + path, {
      method,
      headers: {
        Authorization: "Bearer " + this.token,
        Accept: "application/vnd.github+json",
        "User-Agent": "zenn-book-studio",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
    });
    if (!response.ok) {
      if (response.status === 401) throw new HttpError(401, "GitHubに再ログインしてください");
      if ([409, 422].includes(response.status))
        throw new HttpError(
          409,
          "GitHubの更新と競合しました。再読込してください（ブランチ保護設定も確認してください）",
        );
      if (response.status === 404)
        throw new HttpError(404, "リポジトリ・ブランチ・ファイルが見つかりません");
      throw new HttpError(502, "GitHub APIを利用できません。権限・利用制限を確認してください");
    }
    return response.json() as Promise<T>;
  }

  async snapshot(): Promise<Snapshot> {
    const ref = await this.api<{ object: { sha: string } }>(
      "/git/ref/heads/" + this.branch.split("/").map(encodeURIComponent).join("/"),
    );
    const commit = await this.api<{ tree: { sha: string } }>("/git/commits/" + ref.object.sha);
    const tree = await this.api<{ tree: TreeEntry[]; truncated: boolean }>(
      "/git/trees/" + commit.tree.sha + "?recursive=1",
    );
    if (tree.truncated) throw new HttpError(413, "原稿リポジトリが大きすぎます");
    return { head: ref.object.sha, tree: commit.tree.sha, entries: tree.tree };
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
    const blob = await this.api<{ content: string; encoding: string }>("/git/blobs/" + entry.sha);
    if (blob.encoding !== "base64") throw Error("GitHubのファイル形式に対応していません");
    return Uint8Array.from(atob(blob.content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  }

  async read(snapshot: Snapshot, id: string) {
    if (!manuscriptPath.test(id)) throw new HttpError(400, "原稿のパスが正しくありません");
    return new TextDecoder("utf-8", { fatal: true }).decode(await this.blob(snapshot, id));
  }

  async commit(
    snapshot: Snapshot,
    changes: { path: string; source: string; original: string | null }[],
    message: string,
  ) {
    for (const change of changes) {
      if (!manuscriptPath.test(change.path))
        throw new HttpError(400, "原稿のパスが正しくありません");
      if (new TextEncoder().encode(change.source).length > maxManuscriptBytes)
        throw new HttpError(413, "ファイルが大きすぎます");
      const entry = snapshot.entries.find((e) => e.path === change.path);
      if (
        change.original === null
          ? !!entry
          : !entry || (await this.read(snapshot, change.path)) !== change.original
      )
        throw new HttpError(409, "原稿が更新されています。再読込してください");
    }
    const tree = await this.api<{ sha: string }>("/git/trees", "POST", {
      base_tree: snapshot.tree,
      tree: changes.map((c) => ({ path: c.path, mode: "100644", type: "blob", content: c.source })),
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
