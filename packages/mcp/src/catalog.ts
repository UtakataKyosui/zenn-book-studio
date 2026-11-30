// What the MCP server offers, for screens that explain it. Free of Node APIs so browsers can import it.
// Tests check that this matches what the server registers.

export const mcpServerName = "zenn-book-studio";

export interface McpEntry {
  name: string;
  summary: string;
}

export const mcpPrompts: McpEntry[] = [
  {
    name: "review_manuscript",
    summary: "校正・改善点（yomiyasu・tsuzuri）。本文を書き換えずに指摘する",
  },
  {
    name: "rewrite_manuscript",
    summary: "本文の推敲（yomiyasu・tsuzuri）。Zenn 記法を保護して検証してから提案する",
  },
  { name: "continue_manuscript", summary: "続きを書く。末尾に追加する文章を検証してから提案する" },
  { name: "pre_save_check", summary: "保存前チェックの AI 校正。保存するかは指摘を見て選ぶ" },
  { name: "independent_review", summary: "推敲案を別の文脈で原文と比べ、最小限直す" },
];

export const mcpTools: McpEntry[] = [
  { name: "list_manuscripts", summary: "記事・章・本の設定の一覧" },
  { name: "read_manuscript", summary: "原稿を YAML ヘッダーと本文に分けて取得" },
  {
    name: "start_writing_assist",
    summary: "AI 執筆補助と同じ依頼（指示・原稿・スタイルガイド・リンク先）を準備",
  },
  {
    name: "pre_save_check",
    summary: "保存前チェックの AI 校正を準備。本文が変わっていなければ省略",
  },
  { name: "check_review_findings", summary: "校正の指摘の引用が本文にあるかを確認" },
  { name: "protect_zenn_notation", summary: "Zenn 記法を目印に置き換えて保護" },
  { name: "restore_zenn_notation", summary: "目印を元の Zenn 記法に復元" },
  { name: "check_suggestion", summary: "提案の YAML ヘッダー混入と Zenn 記法の欠落を検出" },
  { name: "propose_manuscript_update", summary: "原稿の更新案を検証して返す。保存はしない" },
  { name: "fetch_linked_pages", summary: "本文のリンク先を参照データとして取得" },
];

/** A POSIX shell word, quoted only when it needs to be. */
export const shellWord = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";

/** The commands that register the server with Claude Code and Claude Desktop. */
export function mcpRegistration(server: { command: string; args: string[] }) {
  return {
    claudeCode: ["claude", "mcp", "add", mcpServerName, "--", server.command, ...server.args]
      .map(shellWord)
      .join(" "),
    claudeDesktop: JSON.stringify(
      { mcpServers: { [mcpServerName]: { command: server.command, args: server.args } } },
      null,
      2,
    ),
  };
}
