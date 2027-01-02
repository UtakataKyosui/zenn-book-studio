# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けの本文PDFを確認するローカルCMSです。
[Vite+](https://viteplus.dev/) のpnpmモノレポで、CMS本体と、ほかのCMSでも使えるロジックを別パッケージに分けています。

| ディレクトリ                    | パッケージ                            | 内容                                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/studio`                   | `@utakatakyosui/zenn-book-studio`     | CMS本体。React + shadcn/ui + TanStack Queryの画面と、原稿APIを配信するCLI（`zenn-book-studio`）。使い方は [apps/studio/README.md](apps/studio/README.md)                                                                                                                 |
| `packages/core`                 | `@utakatakyosui/zenn-book-core`       | 原稿ディレクトリの読み書き、ZennのHTML生成、Typstによる本文PDFの組版、GitHubリポジトリの取得（Node.js）                                                                                                                                                                  |
| `packages/github-content-store` | `@utakatakyosui/github-content-store` | GitHubリポジトリをコンテンツの保管先として使う汎用ライブラリ（`fetch`だけで動く）。ツリーとblobのキャッシュ、競合を上書きしないコミット、PRの作成と追記。Zennには依存しない。使い方は [packages/github-content-store/README.md](packages/github-content-store/README.md) |
| `packages/manuscript`           | `@utakatakyosui/zenn-manuscript`      | YAMLヘッダーの分離、WYSIWYG編集中のZenn記法の保護と復元、紙面向けの変換（ブラウザとNode.js）                                                                                                                                                                             |
| `packages/mcp`                  | `@utakatakyosui/zenn-book-mcp`        | Claude Code などからAI執筆補助・保存前のAI校正を使うstdio MCPサーバー（`zenn-book-mcp`、Studioでは `zenn-book-studio mcp`）。Studioはモデルを呼ばない。使い方は [packages/mcp/README.md](packages/mcp/README.md)                                                         |

依存の向きは `studio → mcp → core → manuscript` です。`github-content-store` はどのパッケージにも依存せず、`studio` のクラウド版（Cloudflare Workers）が原稿リポジトリの読み書きに使います。`studio` の画面は `manuscript` を、サーバーは `core` を使います。

## 開発

[Vite+](https://viteplus.dev/guide/) の `vp` コマンドとNode.js 22.18以上を使います。pnpmは `vp` が `package.json` の `devEngines` に従って用意します。
PDFのテストには日本語フォント（Noto Serif CJK JPなど）が必要です。Ubuntuでは `fonts-noto-cjk` をインストールしてください。

```sh
vp install
vp run dev        # CMSの開発サーバー http://127.0.0.1:5173
```

`vp run dev` は依存パッケージをビルドしてから、Viteに原稿APIとZennプレビュー（`ZENN_PORT`、既定4311）を組み込んで起動します。
原稿は初回に `apps/studio/fixtures/manuscripts` を `apps/studio/.dev-manuscripts`（Git管理外）へ複製して使います。手元の原稿を開く場合は `STUDIO_ROOT=/path/to/manuscripts vp run dev` を実行します。

| コマンド                                          | 内容                                                                                                                        |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `vp check`                                        | フォーマット・lint・型検査。ワークスペース内のパッケージはビルド済みの `dist` を参照するため、先に `vp run -r build` を実行 |
| `vp run -r test`                                  | 全パッケージの単体テスト（依存パッケージを先にビルド）                                                                      |
| `vp run -r build`                                 | 全パッケージのビルド。CMSは `apps/studio/dist/client`（画面）と `dist/server`（CLI）に出力                                  |
| `vp run @utakatakyosui/zenn-book-studio#test:e2e` | CMSをビルドしてPlaywrightで画面を検証。事前に `apps/studio` で `vp exec playwright install chromium` を実行                 |
| `./scripts/verify-packages.sh`                    | ビルド後に5パッケージを `pnpm pack` し、空のnpmプロジェクトへインストールしてCLIの配信、MCPサーバーの応答、PDF出力を確認    |

## ドキュメント

詳しい使い方と運用の手順は [ドキュメントサイト](https://utakatakyosui.github.io/zenn-book-studio/) にあります。ソースは [docs](docs) です。

| ページ                                                                                              | 内容                                                 |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [Markdown と日本語の校正](https://utakatakyosui.github.io/zenn-book-studio/proofreading)            | 保存前チェック、原稿チェック、共通Lint設定           |
| [原稿API](https://utakatakyosui.github.io/zenn-book-studio/manuscript-api)                          | `/api/*` のOpenAPI定義と再生成の手順                 |
| [PWA](https://utakatakyosui.github.io/zenn-book-studio/pwa)                                         | インストール、オフライン、Service Workerの更新の確認 |
| [Cloudflare Workersで使う](https://utakatakyosui.github.io/zenn-book-studio/cloudflare-workers)     | オンライン版のビルド、デプロイ、運用                 |
| [AI執筆補助](https://utakatakyosui.github.io/zenn-book-studio/writing-assist)                       | Workers AI での校正・推敲・続きの生成                |
| [開発ハーネス](https://utakatakyosui.github.io/zenn-book-studio/harness)                            | moonのタスク、OpenSpec、AEL、TLA+のモデル検査        |
| [デスクトップアプリ（試作）](https://utakatakyosui.github.io/zenn-book-studio/desktop)              | オフラインで使うアプリのビルド、使える機能、検査     |
| [CI と自動マージ](https://utakatakyosui.github.io/zenn-book-studio/ci)                              | CIのジョブ、自動マージの条件と外部設定               |
| [npm への公開](https://utakatakyosui.github.io/zenn-book-studio/release)                            | リリース手順、Actionsと依存関係の更新                |
| [UI デザイン用の Claude Code スキル](https://utakatakyosui.github.io/zenn-book-studio/contributing) | 同梱しているスキルの使い方                           |

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[Typst](https://typst.app/)を利用しています。
Typstは [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) で、商用で販売する本の組版にも使えます。日本語フォントの用意は [apps/studio/README.md](apps/studio/README.md#pdfの組版とライセンス) を参照してください。

## ライセンス

[MIT License](LICENSE) です。npmの各パッケージにも同じ `LICENSE` を同梱しています。

ビルドすると、バンドルしたサードパーティのパッケージのライセンスを `THIRD_PARTY_LICENSES.txt` として出力します（Studioは `dist/client` と `dist/server`、ほかのパッケージは `dist`）。同梱した原典やフォントのライセンスは `apps/studio/third-party/`・`packages/manuscript/third-party/` と各ディレクトリの `LICENSE` にあります。
