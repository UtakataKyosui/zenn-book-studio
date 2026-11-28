# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けのA5 / B5本文PDFを確認するnpmパッケージです。CLIで編集画面を起動でき、別のCMSからはライブラリとして呼び出せます。

## 起動

Node.js 22.18以上を使います。ソースはTypeScript 7で書かれており、配布物にはビルド済みのJavaScriptが含まれます。このリポジトリを取得し、次を実行してください。

```sh
npm ci
npm exec -- zenn-book-studio /path/to/manuscripts
```

開発中は `npm run build` の後に `node dist/cli.js /path/to/manuscripts` でも起動できます。型チェックは `npm run typecheck` で実行します。
表示される `http://127.0.0.1:4310` を開きます。原稿を選んで編集し「保存」を押すと、元のファイルに反映されます。
「本を作成」で書名とIDを指定し、「章を追加」で本文を書き始められます。章は本の `config.yaml` の `chapters` に自動登録されます。章順の変更はこの配列を編集してください。「ファイルを作成」で直接Markdownを追加した場合は、手動で章順へ登録します。

「Zennで確認」は公式CLIの画面を表示します。「技術書典向けPDF」は同じ章を目次順に組版し、扉・目次・本文・奥付を生成します。未保存の変更があれば保存前に確認し、生成したPDFをダウンロードできます。
PDFはminitypeで本文のローカル画像を読み込みます。外部画像は代替テキスト、Web埋め込みはサービス名とURL、メッセージ・折りたたみは通常の本文になります。表紙、背幅、塗り足し、印刷所ごとの入稿仕様は別途調整してください。
ポートは環境変数 `PORT` と `ZENN_PORT`（既定4311）で変更できます。信頼する原稿を手元で扱うシングルユーザー向けの構成です。

## 同じ原稿でZennと紙の本を書く

Markdownファイルを選ぶとVditorのWYSIWYGエディタが開き、見出し・太字・箇条書き・コード・リンク・表を編集できます。「Markdown」でソース編集に切り替えられます。タイトル・公開設定のYAMLヘッダーは本文から分離し、未編集のヘッダーはそのまま保持します。config.yamlなどの設定ファイルはソースとして編集します。

Zennのメッセージ・折りたたみ・埋め込み・ファイル名付きコード、HTMLや数式のブロックは `zenn-preserved` コードブロックに置き換えてWYSIWYG変換から保護します。元の記法は保存時に復元します。保護ブロックを編集・削除する場合はMarkdownモードを使ってください。保護ブロックが壊れた場合は保存を止めるので、エディタの「元に戻す」で復元してください。通常の本文はWYSIWYG編集時にMarkdownの空白や装飾記法が整形される場合があります。未編集での保存やモード切り替えだけでは原稿を書き換えません。

エディタのスクリプト・CSS・日本語UIはインストールしたパッケージからローカル配信します。原稿画像は `/images/example.png` または章からの相対パスを指定できます（画面表示はPNG / JPEG / GIF / WebP）。

「紙の本の設定」を開くと、Zennの公開設定とは別の `books/<本のID>/print.yaml` を編集できます。

```yaml
size: A5 # A5 または B5。ファイルがなければB5
title: "" # 空欄ならZennの書名を使う
author: 著者名
edition: 2026年11月29日 初版発行
colophon: |
  発行: サークル名
  連絡先: https://example.com
```

本文や設定を編集して「保存」し、ZennとPDFをそれぞれ確認してください。Zenn向けの原稿自体は変換せず、PDF生成時だけ紙面用に変換します。

## GitHubの原稿リポジトリを開く

Gitをインストールした環境で、原稿を管理しているリポジトリを指定できます。

```sh
npm exec -- zenn-book-studio --repo owner/manuscripts ./manuscripts
# SSH認証を使う場合
npm exec -- zenn-book-studio --repo git@github.com:owner/manuscripts.git ./manuscripts
```

取得先を省略すると、カレントディレクトリの下のリポジトリ名のフォルダーを使います。
未取得ならcloneし、既存フォルダーならGitのルートとoriginが指定先に一致することを確認して開きます。
privateリポジトリはGitのcredential helperまたはSSH agentで事前に認証してください。URLへのトークン埋め込みには対応しません。
編集内容はその作業コピーに保存されます。再起動時のpull、commit、pushは行いません。
更新の取得やGitHubへの反映は、変更を確認してから通常のGit操作で実施してください。

## npmパッケージの開発と公開

`npm ci`、`npm test`、`npm pack --dry-run` で依存関係、テスト、配布対象を確認できます。
画面のテストは `npx playwright install chromium` の後に `npm run test:e2e` を実行します。既存のChromeを使う場合は `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` でも確認できます。
CIはmainへのpushとPull RequestでNode.js 22.18 / 24を使って実行します。
Node.js 24ではWYSIWYG編集・保存・PDF出力のブラウザーテストも実行します。
作成したtgzを一時フォルダーへインストールし、CLIとライブラリの読み込みも検証します。
配布対象は `src` とREADMEなどnpmが含めるメタデータのみです。

公開ワークフローは `.github/workflows/publish.yml` です。安定版の `v<version>` タグでテスト後にnpmへ公開し、
タグとpackage.jsonのバージョンが異なる場合は停止します。次の外部設定が必要です。

1. npmで `@utakatakyosui` スコープへの公開権限を用意します。未公開パッケージは、最初に権限のある端末から `npm publish --access public` で初回公開します。
2. GitHubリポジトリに `npm` environmentを作り、必要に応じて承認者と公開可能なタグを設定します。
3. npmのパッケージ設定のTrusted Publisherに、GitHub Actions、owner `UtakataKyosui`、repository `zenn-book-studio`、workflow `publish.yml`、environment `npm` を登録します。
4. 次回から `npm version patch`（またはminor / major）でpackage.jsonとlockfileを更新し、生成されたコミットとタグをレビューしてpushします。

CI/CDの定義を置くだけでは公開されません。タグのpushで公開が始まるため、公開対象の内容を確認してから操作してください。
公開ジョブはNode.js 24とOIDCを使用します。`NPM_TOKEN` は不要です。
詳細は[npmのTrusted Publishing公式ドキュメント](https://docs.npmjs.com/trusted-publishers/)を参照してください。

### Actionsと依存関係の更新

ワークフローが使うActionsは `.github/workflows/actions.lock` でコミットに固定しています。
ワークフローの `uses:` を追加・変更したら [`gh actions-lock`](https://github.com/github/gh-actions-lock) を実行し、更新されたlockfileを一緒にコミットしてください。
`gh actions-lock --verify` で、lockfileがすべてのワークフローを網羅しているかを書き込みなしで確認できます。

Dependabotが毎週npmパッケージとActionsの更新PRを作ります。公開から7日たっていない版は対象外です。

## 他のCMSに組み込む

`npm pack` で作ったtgzをCMS側で `npm install /path/to/package.tgz` すると、以下のAPIを利用できます。

```js
import { openLibrary, renderZenn, renderBookPdf } from '@utakatakyosui/zenn-book-studio';

const library = openLibrary('/path/to/manuscripts');
const id = library.list().find(path => path.startsWith('articles/'));
const original = library.read(id);
const html = await renderZenn(original);
library.save(id, original + '\n追記しました。\n', original);
const pdf = await renderBookPdf(library, 'my-first-book');
```

`save` の第3引数は読み込み時の原稿全文です。外部で更新された場合は保存に失敗します。新規作成では `null` を指定します。
`library.createBook(slug, title)` は空の本を作成し、`library.createChapter(slug, chapter, title)` は章のMarkdownを作成して目次に登録し、そのファイルIDを返します。同じIDの本や章は上書きしません。
`renderZenn` はフロントマターを除いた本文のHTMLを返します。`renderBookPdf` はPDFバイト列を返し、第3引数の `style` と `engine` でminitypeの設定を渡せます。

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[minitype](https://typeset.jp/explanatory/)を利用しています。minitypeには独自の利用条件があります。
