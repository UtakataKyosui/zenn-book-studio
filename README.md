# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けの本文PDFを確認するローカルCMSです。
[Vite+](https://viteplus.dev/) のpnpmモノレポで、CMS本体と、ほかのCMSでも使えるロジックを別パッケージに分けています。

| ディレクトリ          | パッケージ                        | 内容                                                                                                                                                     |
| --------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/studio`         | `@utakatakyosui/zenn-book-studio` | CMS本体。React + shadcn/ui + TanStack Queryの画面と、原稿APIを配信するCLI（`zenn-book-studio`）。使い方は [apps/studio/README.md](apps/studio/README.md) |
| `packages/core`       | `@utakatakyosui/zenn-book-core`   | 原稿ディレクトリの読み書き、ZennのHTML生成、minitypeによる本文PDFの組版、GitHubリポジトリの取得（Node.js）                                               |
| `packages/manuscript` | `@utakatakyosui/zenn-manuscript`  | YAMLヘッダーの分離、WYSIWYG編集中のZenn記法の保護と復元、紙面向けの変換（ブラウザとNode.js）                                                             |

依存の向きは `studio → core → manuscript` です。`studio` の画面は `manuscript` を、サーバーは `core` を使います。

## 開発

[Vite+](https://viteplus.dev/guide/) の `vp` コマンドとNode.js 22.18以上を使います。pnpmは `vp` が `package.json` の `devEngines` に従って用意します。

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
| `./scripts/verify-packages.sh`                    | ビルド後に3パッケージを `pnpm pack` し、空のnpmプロジェクトへインストールしてCLIの配信とPDF出力を確認                       |

shadcn/uiの部品は `apps/studio` で `vp dlx shadcn@latest add <component>` を実行して `src/client/components/ui` に追加します。

## CI

CIはmainへのpushとPull Requestで実行します。変更されたファイルから必要なジョブを選びます。

- `test`: Node.js 22.18 / 24で `vp run -r build`、`vp check`、`vp run -r test`
- `e2e`: Node.js 24でWYSIWYG編集・保存・PDF出力のブラウザーテスト
- `package`: `scripts/verify-packages.sh` でnpmに公開する内容を検証

## npmへの公開

公開ワークフローは `.github/workflows/publish.yml` です。3パッケージは同じバージョンで同時に公開します。
`v<version>` タグをpushすると、タグと3つの `package.json` のバージョンが一致する場合だけ、テストとパッケージ検証の後に `manuscript`、`core`、`studio` の順で公開します。
`pnpm pack` で `workspace:*` を実際のバージョンに置き換えたtgzを、npmのTrusted Publishing（OIDC）で公開します。`NPM_TOKEN` は不要です。

次の外部設定が必要です。

1. npmで `@utakatakyosui` スコープへの公開権限を用意します。未公開の各パッケージは、最初に権限のある端末で `pnpm pack` したtgzを `npm publish <tgz> --access public` で初回公開します。
2. GitHubリポジトリに `npm` environmentを作り、必要に応じて承認者と公開可能なタグを設定します。
3. npmの各パッケージ設定のTrusted Publisherに、GitHub Actions、owner `UtakataKyosui`、repository `zenn-book-studio`、workflow `publish.yml`、environment `npm` を登録します。Trusted Publisherはパッケージごとに登録が必要です。
4. リリース時は3つの `package.json` の `version` を同じ値に更新してコミットし、`v<version>` タグを付けてpushします。

CI/CDの定義を置くだけでは公開されません。タグのpushで公開が始まるため、公開対象の内容を確認してから操作してください。
詳細は[npmのTrusted Publishing公式ドキュメント](https://docs.npmjs.com/trusted-publishers/)を参照してください。

### Actionsと依存関係の更新

ワークフローが使うActionsは `.github/workflows/actions.lock` でコミットに固定しています。
ワークフローの `uses:` を追加・変更したら [`gh actions-lock`](https://github.com/github/gh-actions-lock) を実行し、更新されたlockfileを一緒にコミットしてください。
`gh actions-lock --verify` で、lockfileがすべてのワークフローを網羅しているかを書き込みなしで確認できます。

Dependabotが毎週npmパッケージとActionsの更新PRを作ります。公開から7日たっていない版は対象外です。
Vite+本体のバージョンは `pnpm-workspace.yaml` の `catalog` で固定しています。`vite` と `vitest` はVite+が同梱する版に合わせて上書きしているため、更新時は `vp toolchain` の表示に合わせて3つをそろえてください。

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[minitype](https://typeset.jp/explanatory/)を利用しています。minitypeの利用条件は下記を参照してください。

## minitypeのライセンス

PDFの組版に使う [minitype](https://typeset.jp/)（`@minitype/minitype`）は、[PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) で提供されています。minitypeはnpmの依存パッケージとしてインストールされ、このリポジトリの配布物には含まれません。PDF出力を使う場合は、minitypeの利用条件に従ってください。

minitype 0.2.0のREADMEには、次の利用条件が記載されています。

| 用途                                                                       | 可否                                                                              |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 個人利用を含む非商用目的での利用・改変・再配布                             | 可                                                                                |
| 個人またはサークルによる同人活動を目的とした利用（成果物の有償頒布を含む） | 可                                                                                |
| 商用目的での利用                                                           | 不可。希望する場合は[minitypeの問い合わせ窓口](https://typeset.jp/contact/)へ相談 |

生成したPDFや画像などの成果物には、minitypeのライセンスは適用されません。
同人活動の許可は、LICENSEファイルではなくminitypeのREADMEに記載された作者の許諾です。正確な条件は、インストールされた `node_modules/@minitype/minitype` の `LICENSE` と `README.md` を確認してください。
