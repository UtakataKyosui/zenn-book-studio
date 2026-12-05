# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けの本文PDFを確認するローカルCMSです。
[Vite+](https://viteplus.dev/) のpnpmモノレポで、CMS本体と、ほかのCMSでも使えるロジックを別パッケージに分けています。

| ディレクトリ          | パッケージ                        | 内容                                                                                                                                                                                                             |
| --------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/studio`         | `@utakatakyosui/zenn-book-studio` | CMS本体。React + shadcn/ui + TanStack Queryの画面と、原稿APIを配信するCLI（`zenn-book-studio`）。使い方は [apps/studio/README.md](apps/studio/README.md)                                                         |
| `packages/core`       | `@utakatakyosui/zenn-book-core`   | 原稿ディレクトリの読み書き、ZennのHTML生成、Typstによる本文PDFの組版、GitHubリポジトリの取得（Node.js）                                                                                                          |
| `packages/manuscript` | `@utakatakyosui/zenn-manuscript`  | YAMLヘッダーの分離、WYSIWYG編集中のZenn記法の保護と復元、紙面向けの変換（ブラウザとNode.js）                                                                                                                     |
| `packages/mcp`        | `@utakatakyosui/zenn-book-mcp`    | Claude Code などからAI執筆補助・保存前のAI校正を使うstdio MCPサーバー（`zenn-book-mcp`、Studioでは `zenn-book-studio mcp`）。Studioはモデルを呼ばない。使い方は [packages/mcp/README.md](packages/mcp/README.md) |

依存の向きは `studio → mcp → core → manuscript` です。`studio` の画面は `manuscript` を、サーバーは `core` を使います。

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
| `./scripts/verify-packages.sh`                    | ビルド後に4パッケージを `pnpm pack` し、空のnpmプロジェクトへインストールしてCLIの配信、MCPサーバーの応答、PDF出力を確認    |

### UI デザイン用の Claude Code スキル

`.claude/skills/` に、UI の設計・レビュー用のスキル（impeccable、hallmark、web-design-guidelines、GSAP）を同梱しています。Claude Code で `/impeccable critique apps/studio/src/client/components/...` や `/web-design-guidelines <ファイル>` のように使えます。出典とライセンスは [.claude/THIRD_PARTY_SKILLS.md](.claude/THIRD_PARTY_SKILLS.md) を参照してください。

### UI デザイン用の Claude Code スキル

`.claude/skills/` に、UI の設計・レビュー用のスキル（impeccable、hallmark、web-design-guidelines、GSAP）を同梱しています。Claude Code で `/impeccable critique apps/studio/src/client/components/...` や `/web-design-guidelines <ファイル>` のように使えます。出典とライセンスは [.claude/THIRD_PARTY_SKILLS.md](.claude/THIRD_PARTY_SKILLS.md) を参照してください。

### Markdown と日本語の校正

変更した Markdown を保存すると（Ctrl+S / ⌘S でも保存できます）、導入済みの Lint があれば「保存前チェック」を開きます。指摘があってもそのまま「保存」できます。「AI で校正してから保存」を選ぶと、yomiyasu・tsuzuri の方針を組み込んだ AI 校正で確認してから保存します。「保存のたびに AI 校正を開く」をオンにすると、次からは保存のたびに AI 校正を開きます（ブラウザに記憶します）。Lint も AI 校正も使わない場合は、確認なしで保存します。AI 校正を実行すると API 利用料が発生します。

連携先の原稿ルートの `package.json` に Textlint または MarkdownLint が宣言されていると、編集画面の「原稿チェック」が有効になります。未保存の原稿を、導入されている Lint だけで検査できます。ローカル版・オンライン版ともにブラウザ内の Worker で処理し、検査ルールと日本語辞書はアプリに同梱します。指摘の行番号を押すと Markdown の該当箇所へ移動します。「yomiyasu・tsuzuri で AI 校正」からは Mastra 経由の校正を開けます。

`.markdownlint.json`、`.markdownlint-cli2.jsonc`、`.textlintrc.json`、`prh.yml` を共通設定として同梱しています。Textlint は日本語の技術文書・スペース・表記辞書に加え、`preset-ai-words-ja` で AI 特有の表現を検出します。開発用には CLI でも実行できます。

```sh
pnpm lint:md "apps/studio/fixtures/manuscripts/**/*.md"
pnpm lint:text "apps/studio/fixtures/manuscripts/**/*.md"
pnpm lint:md:fix path/to/article.md
pnpm lint:text:fix path/to/article.md
```

導入判定には、原稿ルートの `package.json` の `dependencies`・`devDependencies`・`optionalDependencies` を使います。Textlint は `textlint`、MarkdownLint は `markdownlint`・`markdownlint-cli`・`markdownlint-cli2` のいずれかが対象です。どちらもなければチェックは無効になります。依存を変更したら画面を再読み込みしてください。子パッケージの探索や、連携先の設定・プラグインの実行は行わず、検査ルールはアプリの共通設定を使います。

### 原稿API

画面とサーバー（ローカルCLIの `src/server/handler.ts`、オンライン版の `src/cloud/worker.ts`）の間の `/api/*` は、`apps/studio/openapi.yaml` に定義しています。[Orval](https://orval.dev/) がこの定義から `apps/studio/src/shared/api.zod.ts` にZodスキーマを生成し、両サーバーはリクエストを、画面（`src/client/lib/api.ts`）はレスポンスをこのスキーマで検証します。

- APIを変えたら `openapi.yaml` を編集し、`vp run @utakatakyosui/zenn-book-studio#generate:api` で再生成してください。生成ファイルは手で編集しません
- CIは `#check:api` で再生成し、生成ファイルが定義とずれていれば失敗します
- 検証に失敗したときは、Zodの英語のメッセージではなく、APIごとの日本語のメッセージを返します
- 画面側はAPI呼び出しをEffect（`apiEffect`）として持ち、React Queryなどからは同じ処理をPromiseにした `api` を使います

shadcn/uiの部品は `apps/studio` で `vp dlx shadcn@latest add <component>` を実行して `src/client/components/ui` に追加します。

### PWA

画面はインストールでき、オフラインでも開けます。[vite-plugin-pwa](https://vite-pwa-org.netlify.app/) がビルド時に `sw.js` を生成します。設定は `apps/studio/src/server/pwa.ts`、マニフェストとアイコンは `apps/studio/public` にあります。開発サーバーでは登録しません。

- 事前にキャッシュするのは、最初の画面が読み込むファイル（`index.html`、エントリのJS・CSS、マニフェスト、アイコン）だけです。遅延読み込みのチャンクと組版エンジン（`/vendor/typst/…`）は、初めて使ったときにキャッシュします
- `/api`、`/auth`、`/preview`、`/images`、`/manuscripts` はログインや開いている原稿リポジトリに依存するため、キャッシュせず、保存済みの画面でも代替しません。経路を足すときは `pwa.ts` と `tests/server/pwa.test.ts` も更新してください
- 新しい版は、開いているタブをすべて閉じた後に有効になります（`skipWaiting` しません）。未保存の原稿を持つタブを再読み込みしないためです
- オフラインでは画面だけが開き、原稿の読み書きは通信エラーになります
- Playwrightの `page.route` はService Workerを経由した要求を捕捉できないため、E2Eでは既定でService Workerを無効にしています。PWAの検証は `e2e/pwa.spec.ts` だけで有効にしています

## Cloudflare Workersで使う

GitHubログイン、原稿リポジトリの選択、保存時のコミットに対応したオンライン版をビルドできます。
WorkerがGitHub APIを呼び、Zenn記法のプレビューとPDF組版はブラウザ内で実行します。
PDFにはTypstのWebAssembly版を使用します。別のPDFサーバーは不要です。
`vp run @utakatakyosui/zenn-book-studio#build:worker`（`cf build`）でBuild Outputを作り、`cf deploy --prebuilt --mode production` でデプロイします。
設定・デプロイ方法は [Cloudflare Workersの運用手順](docs/cloudflare-workers.md) を参照してください。

## CI

CIはmainへのpushとPull Requestで実行します。変更されたファイルから必要なジョブを選びます。

- `test`: Node.js 22.18 / 24で `vp run -r build`、`vp check`、`vp run -r test`
- `e2e`: Node.js 24でWYSIWYG編集・保存・PDF出力のブラウザーテスト
- `package`: `scripts/verify-packages.sh` でnpmに公開する内容を検証

## npmへの公開

公開ワークフローは `.github/workflows/publish.yml` です。4パッケージは同じバージョンで同時に公開します。
`v<version>` タグをpushすると、タグと4つの `package.json` のバージョンが一致する場合だけ、テストとパッケージ検証の後に `manuscript`、`core`、`mcp`、`studio` の順で公開します。
`pnpm pack` で `workspace:*` を実際のバージョンに置き換え、検証に使ったtgzをnpmのTrusted Publishing（OIDC）で公開します。公開時にはprovenanceも付与します。

1. npmで公開済みの4パッケージそれぞれの設定を開き、[Trusted Publisher](https://docs.npmjs.com/trusted-publishers/) にGitHub Actionsを登録します。Organization or userは `UtakataKyosui`、Repositoryは `zenn-book-studio`、Workflow filenameは `publish.yml`、Environment nameは `npm` とし、直接公開（`npm publish`）を許可します。
2. GitHubの `npm` environmentで、公開可能なrefをリリースタグ `v*` に限定します。承認者とタグの作成権限も確認します。
3. リリース時は4つの `package.json` のバージョンを同じ値に更新します。タグをpushすると公開が始まります。

認証で止まった場合は、npmのパッケージごとのTrusted Publisher設定と、GitHub Actionsの実行元・environmentを照合します。トークンへの切り替えはありません。途中で止まった場合は `npm view <パッケージ名>@<バージョン>` で公開済みの版を確認します。公開済みバージョンへ上書きできないため、一部だけ公開済みの場合は、4パッケージを新しい共通バージョンにそろえて次のタグで公開します。

初回のOIDCリリース後に、4パッケージのバージョンとnpm上のprovenanceを確認します。その後、GitHubの `npm` environmentから旧 `NPM_TOKEN` シークレットを削除し、他用途を確認したうえでnpm側の旧トークンを失効するか、このリポジトリの公開権限を外します。

バージョン更新のコミットをmainにマージしたら、mainの最新コミットにタグを付けてpushします（例は `0.1.0` の場合）。

```sh
git checkout main && git pull
git tag v0.1.0
git push origin v0.1.0
```

### Actionsと依存関係の更新

ワークフローが使うActionsは `.github/workflows/actions.lock` でコミットに固定しています。
ワークフローの `uses:` を追加・変更したら [`gh actions-lock`](https://github.com/github/gh-actions-lock) を実行し、更新されたlockfileを一緒にコミットしてください。
`gh actions-lock --verify` で、lockfileがすべてのワークフローを網羅しているかを書き込みなしで確認できます。

Dependabotが毎週npmパッケージとActionsの更新PRを作ります。公開から7日たっていない版は対象外です。
Vite+本体のバージョンは `pnpm-workspace.yaml` の `catalog` で固定しています。`vite` と `vitest` はVite+が同梱する版に合わせて上書きしているため、更新時は `vp toolchain` の表示に合わせて3つをそろえてください。

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[Typst](https://typst.app/)を利用しています。
Typstは [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) で、商用で販売する本の組版にも使えます。日本語フォントの用意は [apps/studio/README.md](apps/studio/README.md#pdfの組版とライセンス) を参照してください。
