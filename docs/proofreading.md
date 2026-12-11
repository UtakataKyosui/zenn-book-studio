---
title: Markdown と日本語の校正
description: 保存前チェック、原稿チェック、共通Lint設定の使い方。
sidebar:
  order: 11
---

変更した Markdown を保存すると（Ctrl+S / ⌘S でも保存できます。Ctrl+Shift+S / ⌘+Shift+S は Lint の自動修正、登録した表記ゆれの統一、登録した語の囲みをしてから保存します）、導入済みの Lint があれば「保存前チェック」を開きます。指摘があってもそのまま「保存」できます。「AI で校正してから保存」を選ぶと、yomiyasu・tsuzuri の方針を組み込んだ AI 校正で確認してから保存します。「保存のたびに AI 校正を開く」をオンにすると、次からは保存のたびに AI 校正を開きます（ブラウザに記憶します）。保存前チェックの「次から Lint のチェックを表示しない」を選ぶか、設定ページの「執筆時設定」で「保存前の Lint チェックを表示する」をオフにすると、Lint の確認画面を開かずに保存します。AI 校正は「保存のたびに AI 校正を開く」で別に切り替えられます。Lint も AI 校正も使わない場合は、確認なしで保存します。AI 校正を実行すると API 利用料が発生します。

連携先の原稿ルートの `package.json` に Textlint または MarkdownLint が宣言されていると、編集画面の「原稿チェック」が有効になります。未保存の原稿を、導入されている Lint だけで検査できます。ローカル版・オンライン版ともにブラウザ内の Worker で処理し、検査ルールと日本語辞書はアプリに同梱します。指摘の行番号を押すと Markdown の該当箇所へ移動します。「yomiyasu・tsuzuri で AI 校正」からは Mastra 経由の校正を開けます。

`.markdownlint.json`、`.markdownlint-cli2.jsonc`、`.textlintrc.json`、`prh.yml` を共通設定として同梱しています。Textlint は日本語の技術文書・スペース・表記辞書に加え、`preset-ai-words-ja` で AI 特有の表現を検出します。開発用には CLI でも実行できます。

```sh
pnpm lint:md "apps/studio/fixtures/manuscripts/**/*.md"
pnpm lint:text "apps/studio/fixtures/manuscripts/**/*.md"
pnpm lint:md:fix path/to/article.md
pnpm lint:text:fix path/to/article.md
```

導入判定には、原稿ルートの `package.json` の `dependencies`・`devDependencies`・`optionalDependencies` を使います。Textlint は `textlint`、MarkdownLint は `markdownlint`・`markdownlint-cli`・`markdownlint-cli2` のいずれかが対象です。どちらもなければチェックは無効になります。依存を変更したら画面を再読み込みしてください。子パッケージの探索や、連携先の設定・プラグインの実行は行わず、検査ルールはアプリの共通設定を使います。

## 表記ゆれの統一

設定ページの「執筆時設定」にある「保存時に統一する表記ゆれ」で、左の欄に揺れた表記、右の欄に使う表記を入れます（例: `サーバ` と `サーバー`）。「追加」で入力欄の対を増やし、✕で減らせます。どちらかが空の行は無視します。保存するとき、本文にある揺れた表記を使う表記に直します。

- コードブロック、インラインコード、YAML ヘッダーの中は変えません。`:::details` のタイトル行も変えません。
- 使う表記を含む語は直しません。`サーバ → サーバー` のとき、`サーバー` はそのままです。
- 英数字の語は、単語の途中には一致しません。
- 直した件数は保存前チェックに「表記ゆれの統一 N 件」と表示します。Ctrl+S（⌘S）は自動修正をしないので、統一もしません。
- オンライン版では、この設定をGitHubアカウントに紐づけてサーバー（Workers KV）に保存し、ほかのブラウザでも使います。ブラウザにも写しを持つため、サーバーに保存できなかったときも、そのブラウザでは使えます。ローカル版では、このブラウザにだけ保存します。
