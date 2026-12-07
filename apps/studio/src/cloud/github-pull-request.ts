/**
 * リモート MCP が原稿を書き込む範囲は「PR を作るところまで」に限る。
 *
 * - 既定ブランチにも、利用者が選んだブランチ（`baseBranch`）にも直接 push しない。
 *   書き込みは `zenn-studio/mcp/<ID>` ブランチへのコミットと、そのブランチからの PR だけ。
 * - 追記できるのは、`repo` 自身の開いている PR のうち、head が `zenn-studio/mcp/` で始まるものだけ。
 *   フォークの PR は対象外。呼び出し側が `baseBranch` を渡すと、base がそのブランチの PR に限る。
 * - 競合は読んだときの内容（`original`）と書く直前の内容を比べて検出し、食い違えば 409 にする。
 *   追記では PR の head ブランチの内容と比べる。ref の更新は `force: false` で、並行する更新を上書きしない。
 * - GitHub App に Pull requests（Read and write）がないインストールでは PR の作成・読み取りが 403 になる。
 *   その 403 は権限の承認を促す文言の `HttpError(403)` に差し替える。
 *
 * `token` / `repo` / `baseBranch` は呼び出し側が OAuth の props から渡す。
 * ツールの入力から受け取った値を渡してはいけない。
 */
import { GithubLibrary, HttpError, manuscriptPath, maxManuscriptBytes } from "./github.ts";
import type { Snapshot } from "./github.ts";

export const mcpBranchPrefix = "zenn-studio/mcp/";

const permissionMessage =
  "GitHub App の Pull requests の権限（Read and write）を承認してください。GitHub の Settings → Applications → Installed GitHub Apps で承認できます";

const branchForbiddenMessage =
  "ブランチを作れませんでした。GitHub App の Contents の権限（Read and write）が承認されていないか、リポジトリの ruleset が zenn-studio/mcp/ から始まるブランチの作成を禁じています。GitHub の Settings → Applications → Installed GitHub Apps の権限と、リポジトリの Settings → Rules を確認してください";

const maxTitleLength = 256;
const maxBodyLength = 65_536;
const maxChanges = 100;
const idAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
const branchAttempts = 4;

export interface ManuscriptChange {
  path: string;
  /** 書き込む内容。`null` は削除。 */
  source: string | null;
  /** 読んだときの内容。`null` は新規作成。 */
  original: string | null;
}

export interface CreatePullRequestInput {
  changes: ManuscriptChange[];
  title: string;
  body?: string;
}

export interface AppendPullRequestInput {
  changes: ManuscriptChange[];
  /** コミットメッセージ。省略時は定型文。 */
  message?: string;
  /** 指定すると、PR の base がこのブランチのものだけに追記できる。 */
  baseBranch?: string;
}

export interface PullRequestResult {
  number: number;
  url: string;
  /** PR の head ブランチ名。 */
  branch: string;
  /** 追加したコミットの SHA。 */
  head: string;
}

interface PullRequest {
  number: number;
  html_url: string;
  state: string;
  head: { ref: string; repo: { full_name: string } | null };
  base?: { ref: string };
}

/** PR に関わる呼び出しの 403 を、権限の承認を促す文言に差し替える。 */
async function pullRequestCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError && error.status === 403)
      throw new HttpError(403, permissionMessage);
    throw error;
  }
}

function branchId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => idAlphabet[byte % idAlphabet.length]).join("");
}

function singleLine(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function validateChanges(changes: ManuscriptChange[]) {
  if (!Array.isArray(changes) || changes.length === 0)
    throw new HttpError(400, "変更するファイルを指定してください");
  if (changes.length > maxChanges) throw new HttpError(400, "変更するファイルが多すぎます");
  const seen = new Set<string>();
  for (const change of changes) {
    if (typeof change.path !== "string" || !manuscriptPath.test(change.path))
      throw new HttpError(400, "原稿のパスが正しくありません");
    if (seen.has(change.path)) throw new HttpError(400, "同じファイルが複数回指定されています");
    seen.add(change.path);
    if (change.source === null && change.original === null)
      throw new HttpError(400, "削除前の原稿が必要です");
    if (
      change.source !== null &&
      new TextEncoder().encode(change.source).length > maxManuscriptBytes
    )
      throw new HttpError(413, "ファイルが大きすぎます");
  }
  if (changes.every((change) => change.source === change.original))
    throw new HttpError(400, "変更がありません");
}

/**
 * `snapshot` の上に 1 コミットを作る（ref は動かさない）。
 * 読んだときの内容と食い違うファイルがあれば、何も作らず 409 を投げる。
 */
async function createCommit(
  library: GithubLibrary,
  snapshot: Snapshot,
  changes: ManuscriptChange[],
  message: string,
) {
  for (const change of changes) {
    const entry = snapshot.entries.find((e) => e.path === change.path);
    if (
      change.original === null
        ? !!entry
        : !entry || (await library.read(snapshot, change.path)) !== change.original
    )
      throw new HttpError(409, "原稿が更新されています。再読込してください");
  }
  const tree = await library.api<{ sha: string }>("/git/trees", "POST", {
    base_tree: snapshot.tree,
    tree: changes.map((c) =>
      c.source === null
        ? { path: c.path, mode: "100644", type: "blob", sha: null }
        : { path: c.path, mode: "100644", type: "blob", content: c.source },
    ),
  });
  const commit = await library.api<{ sha: string }>("/git/commits", "POST", {
    message,
    tree: tree.sha,
    parents: [snapshot.head],
  });
  return commit.sha;
}

/**
 * `baseBranch` の先頭から `zenn-studio/mcp/<ID>` ブランチを切って 1 コミットし、PR を作る。
 *
 * 競合の検出とコミットの作成を先に済ませ、最後にコミットを指す新しいブランチを作る。
 * 競合したときにブランチが残らず、ブランチ名が衝突（既存の ref）したときは別の ID で数回やり直す。
 * PR の作成に失敗してもブランチは削除せず、エラー文にブランチ名を含める
 * （通信エラーで実は PR が作られていた場合に、削除すると PR が閉じられてしまうため）。
 *
 * @throws HttpError 400 入力が正しくない / 403 ブランチを作れない（Contents の権限か ruleset）か Pull requests の権限がない / 409 競合
 */
export async function createManuscriptPullRequest(
  token: string,
  repo: string,
  baseBranch: string,
  input: CreatePullRequestInput,
): Promise<PullRequestResult> {
  const title = typeof input.title === "string" ? singleLine(input.title) : "";
  if (!title || title.length > maxTitleLength)
    throw new HttpError(400, "PR のタイトルは 1〜256 文字で指定してください");
  if (
    input.body !== undefined &&
    (typeof input.body !== "string" || input.body.length > maxBodyLength)
  )
    throw new HttpError(400, "PR の説明が長すぎます");
  validateChanges(input.changes);

  const base = new GithubLibrary(token, repo, baseBranch);
  const snapshot = await base.snapshot();
  const commit = await createCommit(base, snapshot, input.changes, "studio: " + title);

  let branch = "";
  for (let attempt = 1; ; attempt++) {
    branch = mcpBranchPrefix + branchId();
    try {
      await base.api("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: commit });
      break;
    } catch (error) {
      if (error instanceof HttpError && error.status === 403)
        throw new HttpError(403, branchForbiddenMessage);
      // 既存の ref と衝突すると GitHub は 422（GithubLibrary では 409）を返す。
      if (!(error instanceof HttpError && error.status === 409) || attempt >= branchAttempts)
        throw error;
    }
  }

  try {
    const pull = await pullRequestCall(() =>
      base.api<{ number: number; html_url: string }>("/pulls", "POST", {
        title,
        head: branch,
        base: baseBranch,
        body: input.body ?? "",
      }),
    );
    return { number: pull.number, url: pull.html_url, branch, head: commit };
  } catch (error) {
    if (error instanceof HttpError)
      throw new HttpError(
        error.status,
        `${error.message}（ブランチ ${branch} は作成済みです。PR は作成されていません）`,
      );
    throw error;
  }
}

/**
 * 追記してよい PR かを確かめ、その PR を返す。`branch` は PR の head ブランチ。
 * `baseBranch` を渡すと、PR の base もそのブランチに限る。
 *
 * @throws HttpError 403 対象外の PR（ブランチ名・フォーク・base）か Pull requests の権限がない /
 *   404 PR がない / 409 PR が閉じている
 */
export async function findAppendablePullRequest(
  token: string,
  repo: string,
  pullNumber: number,
  baseBranch?: string,
): Promise<Omit<PullRequestResult, "head">> {
  if (!Number.isSafeInteger(pullNumber) || pullNumber <= 0)
    throw new HttpError(400, "PR の番号が正しくありません");
  const probe = new GithubLibrary(token, repo, "");
  const pull = await pullRequestCall(() =>
    probe.api<PullRequest>("/pulls/" + pullNumber).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 404)
        throw new HttpError(404, "PR が見つかりません");
      throw error;
    }),
  );
  if (pull.state !== "open") throw new HttpError(409, "PR は既に閉じられています");
  const branch = pull.head.ref;
  if (!branch.startsWith(mcpBranchPrefix) || branch.length === mcpBranchPrefix.length)
    throw new HttpError(403, `${mcpBranchPrefix} から始まるブランチの PR にだけ追記できます`);
  if (pull.head.repo?.full_name.toLowerCase() !== repo.toLowerCase())
    throw new HttpError(403, "フォークからの PR には追記できません");
  if (baseBranch !== undefined && pull.base?.ref !== baseBranch)
    throw new HttpError(403, `${baseBranch} を base にした PR にだけ追記できます`);
  return { number: pull.number, url: pull.html_url, branch };
}

/**
 * `repo` 自身の開いている PR のうち、head が `zenn-studio/mcp/` で始まるものにコミットを 1 つ足す。
 * `original` は PR の head ブランチ上の内容と比べる。
 *
 * @throws HttpError 400 入力が正しくない / 403 対象外の PR（{@link findAppendablePullRequest}）か
 *   Pull requests の権限がない / 404 PR がない / 409 PR が閉じている・競合
 */
export async function appendToManuscriptPullRequest(
  token: string,
  repo: string,
  pullNumber: number,
  input: AppendPullRequestInput,
): Promise<PullRequestResult> {
  const message = input.message === undefined ? "" : singleLine(input.message);
  if (message.length > maxTitleLength) throw new HttpError(400, "コミットメッセージが長すぎます");
  validateChanges(input.changes);

  const pull = await findAppendablePullRequest(token, repo, pullNumber, input.baseBranch);
  const branch = pull.branch;
  const library = new GithubLibrary(token, repo, branch);
  const snapshot = await library.snapshot();
  const commit = await createCommit(
    library,
    snapshot,
    input.changes,
    message || "studio: update manuscript",
  );
  // force しない。PR の head が並行して進んでいれば GitHub が拒否し、409 になる。
  await library.api(
    "/git/refs/heads/" + branch.split("/").map(encodeURIComponent).join("/"),
    "PATCH",
    {
      sha: commit,
      force: false,
    },
  );
  return { ...pull, head: commit };
}
