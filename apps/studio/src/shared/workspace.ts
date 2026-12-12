export const workspaceHeader = "x-studio-workspace";

/** A precondition for the tab's requests, never a source of repository permissions. */
export function workspaceId(session: {
  login: string | null;
  repo?: string | null;
  branch?: string | null;
}) {
  // Local paths and branch names may contain characters forbidden in HTTP headers.
  return encodeURIComponent(JSON.stringify([session.login, session.repo, session.branch]));
}

export const workspaceChanged =
  "保存先が変わりました。別のタブで元のリポジトリとブランチに戻してから再試行してください。";
