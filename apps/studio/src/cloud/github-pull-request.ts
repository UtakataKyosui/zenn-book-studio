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
 * 処理の本体は `@utakatakyosui/github-content-store` にある。ここは Studio の設定（ブランチ名の接頭辞、
 * 書き込める原稿のパス、日本語の文言）を渡すだけの薄い層。
 *
 * `token` / `repo` / `baseBranch` は呼び出し側が OAuth の props から渡す。
 * ツールの入力から受け取った値を渡してはいけない。
 */
import {
  appendToPullRequest,
  createPullRequest,
  findAppendablePullRequest as findPullRequest,
  type AppendPullRequestInput,
  type CreatePullRequestInput,
  type FileChange,
  type PullRequestResult,
} from "@utakatakyosui/github-content-store";
import { githubMessages } from "./github-messages.ts";
import { manuscriptPath, maxManuscriptBytes } from "./github.ts";

export const mcpBranchPrefix = "zenn-studio/mcp/";

export type ManuscriptChange = FileChange;
export type { AppendPullRequestInput, CreatePullRequestInput, PullRequestResult };

const options = (token: string, repo: string) => ({
  token,
  repo,
  branchPrefix: mcpBranchPrefix,
  isEditable: (path: string) => manuscriptPath.test(path),
  maxFileBytes: maxManuscriptBytes,
  userAgent: "zenn-book-studio",
  messages: githubMessages,
});

/**
 * `baseBranch` の先頭から `zenn-studio/mcp/<ID>` ブランチを切って 1 コミットし、PR を作る。
 *
 * @throws HttpError 400 入力が正しくない / 403 ブランチを作れない（Contents の権限か ruleset）か Pull requests の権限がない / 409 競合
 */
export function createManuscriptPullRequest(
  token: string,
  repo: string,
  baseBranch: string,
  input: CreatePullRequestInput,
) {
  return createPullRequest(options(token, repo), baseBranch, input);
}

/**
 * 追記してよい PR かを確かめ、その PR を返す。`branch` は PR の head ブランチ。
 * `baseBranch` を渡すと、PR の base もそのブランチに限る。
 */
export function findAppendablePullRequest(
  token: string,
  repo: string,
  pullNumber: number,
  baseBranch?: string,
) {
  return findPullRequest(options(token, repo), pullNumber, baseBranch);
}

/**
 * `repo` 自身の開いている PR のうち、head が `zenn-studio/mcp/` で始まるものにコミットを 1 つ足す。
 * `original` は PR の head ブランチ上の内容と比べる。
 */
export function appendToManuscriptPullRequest(
  token: string,
  repo: string,
  pullNumber: number,
  input: AppendPullRequestInput,
) {
  return appendToPullRequest(options(token, repo), pullNumber, input);
}
