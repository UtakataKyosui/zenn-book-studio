# Changelog

<!-- markdownlint-configure-file { "MD024": { "siblings_only": true } } -->

このプロジェクトの主な変更を記録します。書き方は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に沿い、バージョンは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

npmに公開したのは0.1.0と0.2.0です。0.3.0〜0.6.0は、あとから履歴に付けたGitのタグだけで、npmには公開していません。

0.7.0からは [Changesets](https://changesets.dev) で、パッケージごとの `CHANGELOG.md`（`apps/studio/CHANGELOG.md`、`packages/*/CHANGELOG.md`）に書きます。

## [0.6.0] - 2026-12-12

### 追加

- GitHubリポジトリの読み書きを汎用パッケージ `@utakatakyosui/github-content-store` に分けた ([#244])
- PWAのインストール導線を整えた。iOS Safariでは「ホーム画面に追加」を案内する ([#245])

### 変更

- 読み込みを速くし、待ち時間を感じにくくした ([#238])
- 一覧の読み込みで、変わっていないブランチのツリーを取り直さないようにした ([#239])
- 一覧に使う原稿をGitHub GraphQLでまとめて取得するようにした ([#240])
- エディタ（Vditor）をあとから読み込み、一覧の表示では読まないようにした ([#241])

## [0.5.0] - 2026-12-12

### 追加

- 保存時に表記ゆれを統一するようにした ([#227])
- 表記ゆれの設定を、追加・削除できる入力欄の対にした ([#236])

### 変更

- 執筆時設定をKVに保存し、ほかのブラウザでも使えるようにした ([#230])
- プレビューの配置もアカウントへ保存するようにした ([#231])
- AI文章支援の既定モデルをKVへ保存するようにした ([#233])

### 修正

- Code scanningとDependabotの指摘に対応した ([#229])
- `config.yaml` に不備があっても、サイドバーの章を `chapters` の順で並べるようにした ([#232])
- プレビューの目次のはみ出しと、文字数カウンターの表示を直した ([#235], [#237])

### 開発・CI

- デプロイを `void-deploy.yml` にまとめた ([#231])
- デプロイの競合エラーと一時的な失敗を、最大2回まで再試行するようにした ([#233], [#234])

## [0.4.1] - 2026-12-11

### 修正

- 保存前チェックで、校正の指摘を続けて反映できるようにした ([#220])

### 開発・CI

- gh-secureでセキュリティ設定を定期的に監査するようにした ([#221], [#225])
- CIでaptからフォントを入れるのをやめ、ダウンロードの待ち時間を減らした ([#226])

## [0.4.0] - 2026-12-10

### 変更

- Workerの受け口をVoidの `middleware/` で包んで移した ([#197])
- APIをVoidの `routes/` に移し、`worker.ts` を薄いアダプターにした ([#198], [#199], [#200], [#201], [#202])
- 未ログイン時の `/` をVoidのIslandsページとしてサーバーで描画するようにした ([#216], [#217])
- ハッシュ付きの静的ファイルをimmutableとしてキャッシュさせるようにした ([#215])

### 開発・CI

- Voidを使った開発環境を整えた ([#191])
- `void deploy` でのデプロイを整え、手動デプロイもCIと同じ手順にそろえた ([#204], [#208], [#212], [#219])
- デプロイに失敗したらVoidのログをartifactとして上げるようにした ([#205], [#206])
- マージ後のmainへのpushで、検証済みのチェックを重ねて実行しないようにした ([#207])
- ワークフローを編集すると `actions.lock` を自動で更新するhookを追加した ([#210], [#211])

## [0.3.0] - 2026-12-08

### 追加

- リモートMCPのエンドポイントをWorkerに追加した ([#165])
- OAuthの認証前のエンドポイントにレート制限を設けた ([#170])
- `print.yaml` の `design` でPDFのデザインを設定できるようにした ([#181])
- PDFデザインのテーマ（`design.theme`）のプリセットを追加した ([#182])
- StudioからPDFデザインを設定・プレビューできるようにした ([#183])
- PDFデザインのプリセットを作成・選択・削除できるようにした ([#186])
- 選択範囲の書式ボタン、`*` と `` ` `` での囲み、画像のアップロード挿入、保存時の自動修正を追加した ([#187])
- 章の右クリックメニューと、保存まわりの設定を追加した ([#190])

### 変更

- 設定ページを、表示・執筆時・リポジトリ設定ごとに分けて保存できるようにした ([#189])

### 修正

- トークン更新で、GitHub以外の失敗を拒否として扱わないようにした ([#171])
- ブランチ作成の403を、Pull requestsの権限不足として案内しないようにした ([#172])
- kuromojinが下位ディレクトリへ置くライセンス表記も、配布物へ含めるようにした ([#175])
- 長いslugでも、章の有料切り替えボタンが見切れないようにした ([#188])

### ドキュメント

- オンライン版のMCP連携の案内を、リモートMCPを中心に書き直した ([#173])
- READMEの詳細をBlumeのGitHub Pagesサイトへ移した ([#176])
- Cloudflare OAuthクライアントの、版ごとのリダイレクトURLを整理した ([#177])

### 開発・CI

- work専用だったbranch-guardを削除した ([#163])
- CIとCodexのレビューに問題がなければ、自動でマージするようにした ([#174])

## [0.2.0] - 2026-12-07

### 追加

- Cloudflare Workers AIのモデルをAI執筆補助で使えるようにした ([#101], [#114], [#147])
- AI執筆補助にCloudflareのOAuthログインを追加した ([#111], [#154])
- AI執筆補助で選んだモデルを覚え、保存前チェックのAI校正をWorkers AIで自動実行できるようにした ([#106], [#137])
- 執筆欄の右横で、記事・本・PDFをプレビューできるようにした ([#116])
- ブラウザ内のプレビューで、Zennのスタイルとリンクカードを表示するようにした ([#115])
- 章内目次の深さを、`config.yaml` とプレビューから切り替えられるようにした ([#107])
- 表紙がない本に、タイトルから表紙PNGを生成するようにした ([#110])
- 未公開の原稿に、追加元のブランチ名を表示するようにした ([#84], [#92])
- 画面の状態をURLに反映し、再読み込み・戻る・共有に対応した ([#143])
- ヘルプモーダルを追加し、推敲の提案を変更ごとで取り込めるようにした ([#156])
- OGPとrobots.txt、利用規約とプライバシーポリシーを追加した ([#136], [#142])
- Workerのエラー監視とAPIのレート制限を入れた ([#139])
- オンライン版にCSP・HSTS・Permissions-Policyを付けた ([#148])
- 執筆補助を思考の深さ別に比べる手動評価を追加した ([#96])

### 変更

- オンライン版をCloudflare PagesからWorkersへ移した ([#64], [#66], [#67], [#85])
- GitHubログインをGitHub Appに移し、権限を原稿リポジトリだけに絞った ([#141])
- 設定をDialogから独立したページに移した ([#145])
- リポジトリ設定で、ブランチの開き方をいつでも選べるようにした ([#62])
- 本のチャプター管理とZennのプレビューを改善した ([#91])
- 記事の編集画面ではサイドバーを省き、モバイルの目次をドロワーにした ([#140])
- モバイルのダッシュボードを、絞り込みモーダルと行のリストにした ([#146])
- モバイルで、選択した文字列の近くに書式のTooltipを出すようにした ([#144])
- 記事カードにtopicsのBadgeを付け、トピックの絞り込みをComboboxにした ([#138])
- Studioのshadcn/uiをBase UIに移し、日本語の表示にNoto Sans JPを使うようにした ([#118], [#119])
- MIT Licenseを付けた ([#158])

### 修正

- ローカルのリンク参照で、DNS解決後の接続先を検証するようにした ([#94])
- 表紙の長いタイトルが切れる問題と、Cloudflareログインの期限切れの表示を直した ([#113])
- MCPの登録コマンドで、MCP専用のパッケージを案内するようにした ([#155])
- CIの失敗（フォーマットとオンライン版のe2e）を直した ([#109])

### ドキュメント

- Service Workerの新しい版を確かめる手順をREADMEに書き足した ([#152])
- Issue・PRのテンプレートとCONTRIBUTING.mdを追加した ([#157])

### 開発・CI

- 配布したCLIでMCPの推敲フローを検証するようにした ([#95])
- branch-guardでworkからmainへのPRを止めるようにした ([#69], [#71], [#72])
- `.agents/skills` にUIデザイン用のスキルを追加した ([#108])
- npmへの公開をTrusted Publishingにし、使えないときは `NPM_TOKEN` で認証するようにした ([#158], [#159])
- 依存パッケージを更新した ([#79], [#80], [#82], [#86])

## [0.1.0] - 2026-12-01

最初のリリースです。

### 追加

- GitHubの原稿リポジトリを読み込み、WYSIWYGで編集して、技術書典向けの本文PDFを出力できるようにした ([#1], [#2])
- 本文PDFの組版にTypstを使うようにした ([#10])
- Cloudflare Pages向けのオンライン版と、ブラウザ内でWasmを使うPDF生成を追加した ([#18])
- 記事・本を選んで編集できるダッシュボードを追加し、公開状態の表示とメタデータでの絞り込みに対応した ([#36], [#38])
- 意味検索を追加し、記事・章の編集操作を改善した ([#37])
- 本のID（slug）を変えられるようにし、サイドバーでは本をタイトルで表示するようにした ([#34], [#35])
- Service Workerで画面をインストールでき、オフラインでも開けるようにした ([#31])
- MastraによるAI執筆補助を追加し、構造化した校正とスタイルガイドに対応した ([#41], [#49])
- 原稿のLintと、yomiyasu・tsuzuriによる保存前チェックを追加した ([#50])
- 表紙の管理とリモートブランチの選択を追加し、cover.pngをPDFの表紙として使えるようにした ([#51])
- Claude CodeなどからAI執筆補助を使えるMCPサーバーを追加した ([#54], [#60])
- リポジトリ設定から、article/・book/ の新しいブランチを作れるようにした ([#57])
- AI機能のデータの扱い（学習への利用）について注記を追加した ([#52])
- UIデザイン用のClaude Codeスキルを同梱した ([#55])

### 変更

- Vite+ のmonorepoに分け、CMSをReactアプリにした ([#6])
- 執筆UIを幾何学的なデザインに刷新した ([#22])
- 設定から原稿リポジトリを選べるようにし、プレビューをモーダルにした ([#23])
- OpenAPIの定義から生成したZodスキーマで、原稿APIを検証するようにした ([#30])
- 保存したとき、一覧を必要な場合だけ取り直すようにした ([#39])
- shadcn/uiのコンポーネントを使える箇所で使うようにした ([#40])
- スマホでも執筆しやすいように編集画面を調整した ([#61])

### 修正

- bugラベルのIssue #11〜#17を直した ([#20])
- GitHubとの通信エラーをEffectで分類して表示するようにした ([#25])
- GitHub APIを呼ぶときのredirectをmanualにした ([#32])
- Vditorのツールバーのツールチップを下向きで表示するようにした ([#33])
- impeccableの批評で見つかったStudioのUIの問題を直した ([#56])

### 開発・CI

- npm向けのCI/CD、Actionsのlockfile、Dependabotを追加した ([#1], [#3])
- Cloudflare Pagesへ自動でデプロイするようにした ([#19], [#21], [#26])
- 成功済みのチェックとビルド成果物を使い回すようにした ([#24])
- npm environmentの `NPM_TOKEN` でパッケージを公開するようにした ([#58])
- 依存パッケージを更新した ([#4], [#5], [#9])

[0.6.0]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/UtakataKyosui/zenn-book-studio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/UtakataKyosui/zenn-book-studio/releases/tag/v0.1.0
[#1]: https://github.com/UtakataKyosui/zenn-book-studio/pull/1
[#2]: https://github.com/UtakataKyosui/zenn-book-studio/pull/2
[#3]: https://github.com/UtakataKyosui/zenn-book-studio/pull/3
[#4]: https://github.com/UtakataKyosui/zenn-book-studio/pull/4
[#5]: https://github.com/UtakataKyosui/zenn-book-studio/pull/5
[#6]: https://github.com/UtakataKyosui/zenn-book-studio/pull/6
[#9]: https://github.com/UtakataKyosui/zenn-book-studio/pull/9
[#10]: https://github.com/UtakataKyosui/zenn-book-studio/pull/10
[#18]: https://github.com/UtakataKyosui/zenn-book-studio/pull/18
[#19]: https://github.com/UtakataKyosui/zenn-book-studio/pull/19
[#20]: https://github.com/UtakataKyosui/zenn-book-studio/pull/20
[#21]: https://github.com/UtakataKyosui/zenn-book-studio/pull/21
[#22]: https://github.com/UtakataKyosui/zenn-book-studio/pull/22
[#23]: https://github.com/UtakataKyosui/zenn-book-studio/pull/23
[#24]: https://github.com/UtakataKyosui/zenn-book-studio/pull/24
[#25]: https://github.com/UtakataKyosui/zenn-book-studio/pull/25
[#26]: https://github.com/UtakataKyosui/zenn-book-studio/pull/26
[#30]: https://github.com/UtakataKyosui/zenn-book-studio/pull/30
[#31]: https://github.com/UtakataKyosui/zenn-book-studio/pull/31
[#32]: https://github.com/UtakataKyosui/zenn-book-studio/pull/32
[#33]: https://github.com/UtakataKyosui/zenn-book-studio/pull/33
[#34]: https://github.com/UtakataKyosui/zenn-book-studio/pull/34
[#35]: https://github.com/UtakataKyosui/zenn-book-studio/pull/35
[#36]: https://github.com/UtakataKyosui/zenn-book-studio/pull/36
[#37]: https://github.com/UtakataKyosui/zenn-book-studio/pull/37
[#38]: https://github.com/UtakataKyosui/zenn-book-studio/pull/38
[#39]: https://github.com/UtakataKyosui/zenn-book-studio/pull/39
[#40]: https://github.com/UtakataKyosui/zenn-book-studio/pull/40
[#41]: https://github.com/UtakataKyosui/zenn-book-studio/pull/41
[#49]: https://github.com/UtakataKyosui/zenn-book-studio/pull/49
[#50]: https://github.com/UtakataKyosui/zenn-book-studio/pull/50
[#51]: https://github.com/UtakataKyosui/zenn-book-studio/pull/51
[#52]: https://github.com/UtakataKyosui/zenn-book-studio/pull/52
[#54]: https://github.com/UtakataKyosui/zenn-book-studio/pull/54
[#55]: https://github.com/UtakataKyosui/zenn-book-studio/pull/55
[#56]: https://github.com/UtakataKyosui/zenn-book-studio/pull/56
[#57]: https://github.com/UtakataKyosui/zenn-book-studio/pull/57
[#58]: https://github.com/UtakataKyosui/zenn-book-studio/pull/58
[#60]: https://github.com/UtakataKyosui/zenn-book-studio/pull/60
[#61]: https://github.com/UtakataKyosui/zenn-book-studio/pull/61
[#62]: https://github.com/UtakataKyosui/zenn-book-studio/pull/62
[#64]: https://github.com/UtakataKyosui/zenn-book-studio/pull/64
[#66]: https://github.com/UtakataKyosui/zenn-book-studio/pull/66
[#67]: https://github.com/UtakataKyosui/zenn-book-studio/pull/67
[#69]: https://github.com/UtakataKyosui/zenn-book-studio/pull/69
[#71]: https://github.com/UtakataKyosui/zenn-book-studio/pull/71
[#72]: https://github.com/UtakataKyosui/zenn-book-studio/pull/72
[#79]: https://github.com/UtakataKyosui/zenn-book-studio/pull/79
[#80]: https://github.com/UtakataKyosui/zenn-book-studio/pull/80
[#82]: https://github.com/UtakataKyosui/zenn-book-studio/pull/82
[#84]: https://github.com/UtakataKyosui/zenn-book-studio/pull/84
[#85]: https://github.com/UtakataKyosui/zenn-book-studio/pull/85
[#86]: https://github.com/UtakataKyosui/zenn-book-studio/pull/86
[#91]: https://github.com/UtakataKyosui/zenn-book-studio/pull/91
[#92]: https://github.com/UtakataKyosui/zenn-book-studio/pull/92
[#94]: https://github.com/UtakataKyosui/zenn-book-studio/pull/94
[#95]: https://github.com/UtakataKyosui/zenn-book-studio/pull/95
[#96]: https://github.com/UtakataKyosui/zenn-book-studio/pull/96
[#101]: https://github.com/UtakataKyosui/zenn-book-studio/pull/101
[#106]: https://github.com/UtakataKyosui/zenn-book-studio/pull/106
[#107]: https://github.com/UtakataKyosui/zenn-book-studio/pull/107
[#108]: https://github.com/UtakataKyosui/zenn-book-studio/pull/108
[#109]: https://github.com/UtakataKyosui/zenn-book-studio/pull/109
[#110]: https://github.com/UtakataKyosui/zenn-book-studio/pull/110
[#111]: https://github.com/UtakataKyosui/zenn-book-studio/pull/111
[#113]: https://github.com/UtakataKyosui/zenn-book-studio/pull/113
[#114]: https://github.com/UtakataKyosui/zenn-book-studio/pull/114
[#115]: https://github.com/UtakataKyosui/zenn-book-studio/pull/115
[#116]: https://github.com/UtakataKyosui/zenn-book-studio/pull/116
[#118]: https://github.com/UtakataKyosui/zenn-book-studio/pull/118
[#119]: https://github.com/UtakataKyosui/zenn-book-studio/pull/119
[#136]: https://github.com/UtakataKyosui/zenn-book-studio/pull/136
[#137]: https://github.com/UtakataKyosui/zenn-book-studio/pull/137
[#138]: https://github.com/UtakataKyosui/zenn-book-studio/pull/138
[#139]: https://github.com/UtakataKyosui/zenn-book-studio/pull/139
[#140]: https://github.com/UtakataKyosui/zenn-book-studio/pull/140
[#141]: https://github.com/UtakataKyosui/zenn-book-studio/pull/141
[#142]: https://github.com/UtakataKyosui/zenn-book-studio/pull/142
[#143]: https://github.com/UtakataKyosui/zenn-book-studio/pull/143
[#144]: https://github.com/UtakataKyosui/zenn-book-studio/pull/144
[#145]: https://github.com/UtakataKyosui/zenn-book-studio/pull/145
[#146]: https://github.com/UtakataKyosui/zenn-book-studio/pull/146
[#147]: https://github.com/UtakataKyosui/zenn-book-studio/pull/147
[#148]: https://github.com/UtakataKyosui/zenn-book-studio/pull/148
[#152]: https://github.com/UtakataKyosui/zenn-book-studio/pull/152
[#154]: https://github.com/UtakataKyosui/zenn-book-studio/pull/154
[#155]: https://github.com/UtakataKyosui/zenn-book-studio/pull/155
[#156]: https://github.com/UtakataKyosui/zenn-book-studio/pull/156
[#157]: https://github.com/UtakataKyosui/zenn-book-studio/pull/157
[#158]: https://github.com/UtakataKyosui/zenn-book-studio/pull/158
[#159]: https://github.com/UtakataKyosui/zenn-book-studio/pull/159
[#163]: https://github.com/UtakataKyosui/zenn-book-studio/pull/163
[#165]: https://github.com/UtakataKyosui/zenn-book-studio/pull/165
[#170]: https://github.com/UtakataKyosui/zenn-book-studio/pull/170
[#171]: https://github.com/UtakataKyosui/zenn-book-studio/pull/171
[#172]: https://github.com/UtakataKyosui/zenn-book-studio/pull/172
[#173]: https://github.com/UtakataKyosui/zenn-book-studio/pull/173
[#174]: https://github.com/UtakataKyosui/zenn-book-studio/pull/174
[#175]: https://github.com/UtakataKyosui/zenn-book-studio/pull/175
[#176]: https://github.com/UtakataKyosui/zenn-book-studio/pull/176
[#177]: https://github.com/UtakataKyosui/zenn-book-studio/pull/177
[#181]: https://github.com/UtakataKyosui/zenn-book-studio/pull/181
[#182]: https://github.com/UtakataKyosui/zenn-book-studio/pull/182
[#183]: https://github.com/UtakataKyosui/zenn-book-studio/pull/183
[#186]: https://github.com/UtakataKyosui/zenn-book-studio/pull/186
[#187]: https://github.com/UtakataKyosui/zenn-book-studio/pull/187
[#188]: https://github.com/UtakataKyosui/zenn-book-studio/pull/188
[#189]: https://github.com/UtakataKyosui/zenn-book-studio/pull/189
[#190]: https://github.com/UtakataKyosui/zenn-book-studio/pull/190
[#191]: https://github.com/UtakataKyosui/zenn-book-studio/pull/191
[#197]: https://github.com/UtakataKyosui/zenn-book-studio/pull/197
[#198]: https://github.com/UtakataKyosui/zenn-book-studio/pull/198
[#199]: https://github.com/UtakataKyosui/zenn-book-studio/pull/199
[#200]: https://github.com/UtakataKyosui/zenn-book-studio/pull/200
[#201]: https://github.com/UtakataKyosui/zenn-book-studio/pull/201
[#202]: https://github.com/UtakataKyosui/zenn-book-studio/pull/202
[#204]: https://github.com/UtakataKyosui/zenn-book-studio/pull/204
[#205]: https://github.com/UtakataKyosui/zenn-book-studio/pull/205
[#206]: https://github.com/UtakataKyosui/zenn-book-studio/pull/206
[#207]: https://github.com/UtakataKyosui/zenn-book-studio/pull/207
[#208]: https://github.com/UtakataKyosui/zenn-book-studio/pull/208
[#210]: https://github.com/UtakataKyosui/zenn-book-studio/pull/210
[#211]: https://github.com/UtakataKyosui/zenn-book-studio/pull/211
[#212]: https://github.com/UtakataKyosui/zenn-book-studio/pull/212
[#215]: https://github.com/UtakataKyosui/zenn-book-studio/pull/215
[#216]: https://github.com/UtakataKyosui/zenn-book-studio/pull/216
[#217]: https://github.com/UtakataKyosui/zenn-book-studio/pull/217
[#219]: https://github.com/UtakataKyosui/zenn-book-studio/pull/219
[#220]: https://github.com/UtakataKyosui/zenn-book-studio/pull/220
[#221]: https://github.com/UtakataKyosui/zenn-book-studio/pull/221
[#225]: https://github.com/UtakataKyosui/zenn-book-studio/pull/225
[#226]: https://github.com/UtakataKyosui/zenn-book-studio/pull/226
[#227]: https://github.com/UtakataKyosui/zenn-book-studio/pull/227
[#229]: https://github.com/UtakataKyosui/zenn-book-studio/pull/229
[#230]: https://github.com/UtakataKyosui/zenn-book-studio/pull/230
[#231]: https://github.com/UtakataKyosui/zenn-book-studio/pull/231
[#232]: https://github.com/UtakataKyosui/zenn-book-studio/pull/232
[#233]: https://github.com/UtakataKyosui/zenn-book-studio/pull/233
[#234]: https://github.com/UtakataKyosui/zenn-book-studio/pull/234
[#235]: https://github.com/UtakataKyosui/zenn-book-studio/pull/235
[#236]: https://github.com/UtakataKyosui/zenn-book-studio/pull/236
[#237]: https://github.com/UtakataKyosui/zenn-book-studio/pull/237
[#238]: https://github.com/UtakataKyosui/zenn-book-studio/pull/238
[#239]: https://github.com/UtakataKyosui/zenn-book-studio/pull/239
[#240]: https://github.com/UtakataKyosui/zenn-book-studio/pull/240
[#241]: https://github.com/UtakataKyosui/zenn-book-studio/pull/241
[#244]: https://github.com/UtakataKyosui/zenn-book-studio/pull/244
[#245]: https://github.com/UtakataKyosui/zenn-book-studio/pull/245
