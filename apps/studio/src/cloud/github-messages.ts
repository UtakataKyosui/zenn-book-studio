import type { Messages } from "@utakatakyosui/github-content-store";

/** The Japanese messages Studio shows for GitHub failures. */
export const githubMessages: Messages = {
  network: "GitHubに接続できませんでした。しばらく待って再読み込みしてください",
  payload: "GitHubからの応答を読み取れませんでした。再読み込みしてください",
  unauthorized: "GitHubの認証が切れています。再ログインしてください",
  rateLimited: "GitHub APIの利用制限に達しました。しばらく待って再読み込みしてください",
  forbidden: "GitHubへのアクセスが拒否されました。アプリの権限と組織の承認を確認してください",
  notFound: "リポジトリ・ブランチ・ファイルが見つかりません",
  conflict: "GitHubの更新と競合しました。再読込してください（ブランチ保護設定も確認してください）",
  upstream: "GitHub APIでエラーが発生しました。しばらく待って再読み込みしてください",
  repositoryTooLarge: "原稿リポジトリが大きすぎます",
  fileNotFound: "ファイルが見つかりません",
  fileTooLarge: "ファイルが大きすぎます",
  invalidPath: "原稿のパスが正しくありません",
  deleteNeedsOriginal: "削除前の原稿が必要です",
  stale: "原稿が更新されています。再読込してください",
  noChanges: "変更するファイルを指定してください",
  tooManyChanges: "変更するファイルが多すぎます",
  duplicatePath: "同じファイルが複数回指定されています",
  nothingChanged: "変更がありません",
  invalidTitle: "PR のタイトルは 1〜256 文字で指定してください",
  bodyTooLong: "PR の説明が長すぎます",
  commitMessageTooLong: "コミットメッセージが長すぎます",
  pullRequestPermission:
    "GitHub App の Pull requests の権限（Read and write）を承認してください。GitHub の Settings → Applications → Installed GitHub Apps で承認できます",
  branchForbidden: (prefix) =>
    `ブランチを作れませんでした。GitHub App の Contents の権限（Read and write）が承認されていないか、リポジトリの ruleset が ${prefix} から始まるブランチの作成を禁じています。GitHub の Settings → Applications → Installed GitHub Apps の権限と、リポジトリの Settings → Rules を確認してください`,
  invalidPullNumber: "PR の番号が正しくありません",
  pullNotFound: "PR が見つかりません",
  pullClosed: "PR は既に閉じられています",
  pullBranchOnly: (prefix) => `${prefix} から始まるブランチの PR にだけ追記できます`,
  pullFork: "フォークからの PR には追記できません",
  pullBaseOnly: (base) => `${base} を base にした PR にだけ追記できます`,
  pullFailed: (reason, branch) =>
    `${reason}（ブランチ ${branch} は作成済みです。PR は作成されていません）`,
  createCommitMessage: (title) => "studio: " + title,
  appendCommitMessage: "studio: update manuscript",
};
