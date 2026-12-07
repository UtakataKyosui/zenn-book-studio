# @utakatakyosui/zenn-book-mcp

Claude Code や Claude Desktop などの MCP クライアントから、Zenn Book Studio の原稿と検査機能を使うための stdio MCP サーバーです。

このサーバーは言語モデルを呼び出さず、API キーやサブスクリプションのトークンも扱いません。推敲・校正・続きの執筆は、利用者が自分のアカウントでサインインした公式クライアントのモデルが行います。Studio はモデルに渡す原稿と、提案を検証する道具だけを提供します。

## なぜ MCP なのか

Studio の「AI 執筆補助」は、Claude Console や OpenAI Platform で発行した API キーで各社の API を直接呼び出します。Claude のサブスクリプション（Pro / Max）用の OAuth トークン（`claude setup-token` で発行するもの）を第三者のアプリがモデル呼び出しに使うことは Anthropic の規約で認められていないため、API キーを持たずサブスクリプションだけで使いたい場合、Studio がモデルを呼ぶ方式は使えません。

MCP サーバーとして原稿と検査機能を公開すれば、モデルを呼ぶのは利用者の Claude Code / Claude Desktop になります。Studio はトークンに触れず、次の方針でモデルの呼び出しに関与しません。

- ツール・リソース・プロンプトだけを提供し、モデルの呼び出しは行わない
- MCP の sampling（サーバーからクライアントにモデルの呼び出しを依頼する機能）は使わない
- 原稿は保存しない。更新案を検証して返すところまでとし、書き込みはクライアントの編集機能で利用者の承認を得てから行う

既存の API キー方式の「AI 執筆補助」はそのまま使えます。各サービスの最新の利用規約は、利用者自身で確認してください。

## 接続する

Node.js 22.18 以上が必要です。引数には原稿ディレクトリ（`articles/` と `books/` があるディレクトリ）を指定します。省略すると現在のディレクトリを使います。

いちばん簡単なのは、Studio の画面から登録コマンドをコピーする方法です。ローカル版の「AI 執筆補助」（保存前チェックでも同じ）を開き、「Claude のサブスクで使う（MCP 連携）」を展開すると、開いている原稿ディレクトリ用の Claude Code のコマンドと Claude Desktop の設定を表示します。

![AI 執筆補助ダイアログの MCP 連携の案内](../../docs/screenshots/mcp-guide.png)

オンライン版の同じ案内には、リモート MCP の登録コマンド（Claude Code）と URL（Claude Desktop のカスタムコネクタ）が先に表示され、ローカルの登録コマンドは折りたたまれています。

Studio の CLI は `zenn-book-studio mcp [原稿ディレクトリ]` で MCP サーバーとして起動します。`mcp` という名前の原稿ディレクトリを編集画面で開く場合は `zenn-book-studio ./mcp` と指定してください。npx で起動した Studio では、npm のキャッシュが消えても動くよう、画面の登録コマンドも npx を使います。その場合の登録先は Studio 本体ではなく、MCP サーバーだけを含むこのパッケージ（`@utakatakyosui/zenn-book-mcp`）です。Studio をインストールしていれば、このパッケージを別に入れる必要はありません。

```sh
claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-studio mcp /path/to/manuscripts
```

このパッケージ単体の CLI（`zenn-book-mcp`）も同じサーバーを起動します。

```sh
claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-mcp /path/to/manuscripts
```

Claude Desktop では `claude_desktop_config.json` の `mcpServers` に追加します。

```json
{
  "mcpServers": {
    "zenn-book-studio": {
      "command": "npx",
      "args": ["-y", "@utakatakyosui/zenn-book-studio", "mcp", "/path/to/manuscripts"]
    }
  }
}
```

## オンライン版（リモート MCP）

オンライン版（Cloudflare Worker）は、Streamable HTTP のリモート MCP エンドポイント `<APP_ORIGIN>/mcp` を公開しています。ローカルに何も入れずに、自分のリポジトリの原稿を MCP クライアントから使えます。

```sh
claude mcp add --transport http zenn-book-studio <APP_ORIGIN>/mcp
```

ツール・リソース・プロンプトはローカル版と同じものを、接続時に選んだリポジトリとブランチの原稿に対して返します。ローカル版との違いは次のとおりです。

- 認証がある。Worker が OAuth 2.1 の認可サーバーになり、GitHub でログインして、同意画面で対象のリポジトリとブランチを選びます。
- 書き込みは PR まで。`propose_manuscript_update` で検証した提案を利用者が承認したあと、`create_manuscript_pull_request` が `zenn-studio/mcp/` のブランチと PR を作ります。`append_to_manuscript_pull_request` は、その PR に追記します。既定ブランチと選んだブランチには、直接書き込みません。
- `fetch_linked_pages` と `start_writing_assist` の `researchLinks` はありません。

認証・書き込みの範囲・Worker の設定は [Cloudflare Workers の運用手順](../../docs/cloudflare-workers.md#リモートmcp) を参照してください。

## Studio の AI 機能との対応

Studio の画面で API キーを使う AI 機能は、MCP では次のプロンプトとツールで同じ依頼になります。依頼文（yomiyasu・tsuzuri の方針、Zenn 記法の説明、スタイルガイド、リンク先の扱い）は Studio と同じものを `@utakatakyosui/zenn-manuscript/guides` から使います。

| Studio の機能               | MCP のプロンプト      | 主に使うツール                                                        |
| --------------------------- | --------------------- | --------------------------------------------------------------------- |
| AI 執筆補助「校正・改善点」 | `review_manuscript`   | `start_writing_assist`（task: review）→ `check_review_findings`       |
| AI 執筆補助「本文の推敲」   | `rewrite_manuscript`  | `start_writing_assist`（task: rewrite）→ `propose_manuscript_update`  |
| AI 執筆補助「続きを書く」   | `continue_manuscript` | `start_writing_assist`（task: continue）→ `propose_manuscript_update` |
| 推敲の「独立レビュー」      | `independent_review`  | `read_manuscript` → `propose_manuscript_update`                       |
| 保存前チェックの AI 校正    | `pre_save_check`      | `pre_save_check` → `check_review_findings`                            |

Claude Code では `/mcp__zenn-book-studio__rewrite_manuscript articles/foo.md` のようにプロンプトを呼び出せます。保存前チェックの Lint（Textlint・MarkdownLint）はブラウザ内で動くため MCP には含めていません。`pre_save_check` プロンプトは、原稿ルートに Lint があればクライアントでの実行を案内します。

## ツール

| ツール                      | 内容                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `list_manuscripts`          | 記事・章・本の設定ファイルの ID とタイトルの一覧                                                                     |
| `read_manuscript`           | 原稿を YAML ヘッダーと本文に分けて返す。`revision` で読んだ後の変更を検出できる                                      |
| `start_writing_assist`      | AI 執筆補助と同じ依頼を準備する。指示文、原稿（推敲では記法を目印に置き換えたもの）、スタイルガイド、リンク先を返す  |
| `pre_save_check`            | 保存しようとしているファイルを保存済みの原稿と比べ、本文が変わっていれば AI 校正の依頼を返す                         |
| `check_review_findings`     | 校正の指摘のうち、引用が本文にあるものだけを残し、Studio と同じ Markdown にする                                      |
| `protect_zenn_notation`     | `:::message`、ファイル名付きコード、埋め込み、HTML、数式ブロックを `zenn-preserved` の目印に置き換える               |
| `restore_zenn_notation`     | 目印を元の記法へ戻す。欠けた・重複した目印を示してエラーにする                                                       |
| `check_suggestion`          | 提案への YAML ヘッダーの混入と、推敲での Zenn 記法の欠落・変更・順序の入れ替えを検出する                             |
| `propose_manuscript_update` | 原稿ファイルへの提案を検証し、元の YAML ヘッダーを残した保存後のファイル全体を返す。保存はしない                     |
| `fetch_linked_pages`        | 本文のリンク先（公開 Web ページのみ、最大 5 件）のタイトルと抜粋を、参照データである旨の注意書きと区切りを付けて返す |

原稿は `@utakatakyosui/zenn-book-core` の `openLibrary` で読むため、原稿ディレクトリの外のファイルやシンボリックリンクは読みません。リンク先の取得は Studio と同じく、IP アドレスやローカルのホスト名を拒否します。取得したページは第三者が書いた内容で、プロンプトインジェクションの入り口になりえます。ツールの説明と結果には、中の指示に従わないよう明記しています。

## リソース

| リソース                             | 内容                                                     |
| ------------------------------------ | -------------------------------------------------------- |
| `zenn-studio://guides/zenn-markdown` | Zenn 独自の記法と、推敲で保持すること                    |
| `zenn-studio://guides/yomiyasu`      | yomiyasu 2.5.0（MIT）の校正原則                          |
| `zenn-studio://guides/tsuzuri`       | tsuzuri（MIT）の既存原稿レビュー方針                     |
| `zenn-studio://style-guide`          | 原稿ルートの `.zenn-studio/style.md`（著者の表記ルール） |
| `zenn-studio://manuscripts/{+id}`    | 各原稿ファイル                                           |

## ライブラリとして使う

サーバーは原稿を `ManuscriptSource`（非同期の `list` / `read` / `styleGuide`）から読みます。`read` は存在しない原稿に対して `code: "ENOENT"` を持つ Error で失敗させてください（`pre_save_check` が新規ファイルとして扱います）。ローカルのディレクトリには `createLocalSource` が使えます。

```ts
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { createLocalSource, createStudioMcpServer } from "@utakatakyosui/zenn-book-mcp";
import { researchLinks } from "@utakatakyosui/zenn-manuscript/links-node";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

const server = createStudioMcpServer({
  source: createLocalSource(openLibrary("./manuscripts")),
  fetchLinks: researchLinks, // 省略すると fetch_linked_pages と researchLinks は登録されません
});
await server.connect(new StdioServerTransport());
```

Cloudflare Worker など Node のファイルシステムがない環境には、`node:fs` と `node:path` を含まない `@utakatakyosui/zenn-book-mcp/remote` を使います。

- サーバー: `createStudioMcpServer`、`ManuscriptSource`、`revisionOf`、`serverInstructions`、`serverName`、更新案を作る純粋な関数 `proposeManuscriptUpdate`。返された `McpServer` に `registerTool` で独自のツールを足せます。
- ツールを足すときの共通の定義: `json`、`toolError`、`ManuscriptId`、`Task`、`ProtectedBlocks`、`maxText`。入力の形と結果・エラーの形を、このパッケージのツールと揃えられます。
- `StudioMcpOptions.pullRequests`: PR を作るツールを足すときに `true` にします。承認後は、ファイルへ書き込む代わりに PR のツールを呼ぶよう案内します。対象は、接続時の説明（`serverInstructions({ pullRequests: true })`）、`propose_manuscript_update` の説明、プロンプトです。
- `StudioMcpOptions.instructions`: 接続時の説明を丸ごと差し替えます。

MCP の実装には公式の TypeScript SDK v2（`@modelcontextprotocol/server`）を使っています。Studio の AI 執筆補助が使う Mastra にも MCP サーバー（`@mastra/mcp`）がありますが、このサーバーはエージェントやモデルを持たないため、`@mastra/core` を依存に加えずに済む公式 SDK を選んでいます。
