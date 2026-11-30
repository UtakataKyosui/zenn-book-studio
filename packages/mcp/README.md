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

Claude Code:

```sh
claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-mcp /path/to/manuscripts
```

このリポジトリでビルドしたものを使う場合:

```sh
vp run -r build
claude mcp add zenn-book-studio -- node /path/to/zenn-book-studio/packages/mcp/dist/cli.mjs /path/to/manuscripts
```

Claude Desktop では `claude_desktop_config.json` の `mcpServers` に追加します。

```json
{
  "mcpServers": {
    "zenn-book-studio": {
      "command": "npx",
      "args": ["-y", "@utakatakyosui/zenn-book-mcp", "/path/to/manuscripts"]
    }
  }
}
```

オンライン版（Cloudflare Worker）は、リモート MCP の認証設計が必要なため対象外です。

## ツール

| ツール                      | 内容                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `list_manuscripts`          | 記事・章・本の設定ファイルの ID とタイトルの一覧                                                                     |
| `read_manuscript`           | 原稿を YAML ヘッダーと本文に分けて返す。`revision` で読んだ後の変更を検出できる                                      |
| `protect_zenn_notation`     | `:::message`、ファイル名付きコード、埋め込み、HTML、数式ブロックを `zenn-preserved` の目印に置き換える               |
| `restore_zenn_notation`     | 目印を元の記法へ戻す。欠けた・重複した目印を示してエラーにする                                                       |
| `check_suggestion`          | 提案への YAML ヘッダーの混入と、推敲での Zenn 記法の欠落・変更・順序の入れ替えを検出する                             |
| `check_review_quotes`       | 校正の指摘が引用した文が本文に実在するかを確認する                                                                   |
| `propose_manuscript_update` | 原稿ファイルへの提案を検証し、元の YAML ヘッダーを残した保存後のファイル全体を返す。保存はしない                     |
| `fetch_linked_pages`        | 本文のリンク先（公開 Web ページのみ、最大 5 件）のタイトルと抜粋を、参照データである旨の注意書きと区切りを付けて返す |

原稿は `@utakatakyosui/zenn-book-core` の `openLibrary` で読むため、原稿ディレクトリの外のファイルやシンボリックリンクは読みません。リンク先の取得は Studio と同じく、IP アドレスやローカルのホスト名を拒否します。取得したページは第三者が書いた内容で、プロンプトインジェクションの入り口になりえます。ツールの説明と結果には、中の指示に従わないよう明記しています。

## リソースとプロンプト

| 種類       | 名前                                 | 内容                                                     |
| ---------- | ------------------------------------ | -------------------------------------------------------- |
| リソース   | `zenn-studio://guides/zenn-markdown` | Zenn 独自の記法と、推敲で保持すること                    |
| リソース   | `zenn-studio://style-guide`          | 原稿ルートの `.zenn-studio/style.md`（著者の表記ルール） |
| リソース   | `zenn-studio://manuscripts/{+id}`    | 各原稿ファイル                                           |
| プロンプト | `rewrite_manuscript`                 | 記法を保護して推敲し、検証してから提案する手順           |
| プロンプト | `review_manuscript`                  | 本文を書き換えずに、引用付きで指摘する手順               |
| プロンプト | `independent_review`                 | 推敲案を別の文脈（サブエージェントなど）で見直す手順     |

Claude Code では `/mcp__zenn-book-studio__rewrite_manuscript articles/foo.md` のようにプロンプトを呼び出せます。

## ライブラリとして使う

```ts
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { createStudioMcpServer } from "@utakatakyosui/zenn-book-mcp";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

const server = createStudioMcpServer({ library: openLibrary("./manuscripts") });
await server.connect(new StdioServerTransport());
```

MCP の実装には公式の TypeScript SDK v2（`@modelcontextprotocol/server`）を使っています。Studio の AI 執筆補助が使う Mastra にも MCP サーバー（`@mastra/mcp`）がありますが、このサーバーはエージェントやモデルを持たないため、`@mastra/core` を依存に加えずに済む公式 SDK を選んでいます。
