# Zenn Book Studio

Zennの記事と本をローカルで編集し、同じ原稿のZenn画面と技術同人誌のB5本文PDFを確認するためのnpmパッケージです。CLIで編集画面を起動でき、別のCMSからはライブラリとして呼び出せます。

## 起動

Node.js 22.13以上を使います。このリポジトリを取得し、次を実行してください。

```sh
npm ci
npm exec -- zenn-book-studio /path/to/manuscripts
```

開発中は `node src/cli.js /path/to/manuscripts` でも起動できます。
表示される `http://127.0.0.1:4310` を開きます。原稿を選んで編集し「保存」を押すと、元のファイルに反映されます。
新規作成では記事、章、本の設定ファイルを追加できます。章を追加したら本の `config.yaml` の `chapters` に拡張子なしのファイル名を追記してください。

「Zennで確認」は公式CLIの画面を表示します。「本をPDFで確認」は選択中の本の設定を読み、書名・紹介文と全章を目次順に組版します。未保存の変更があれば保存前に確認します。
PDFはminitypeの標準Markdown変換を使い、本文のローカル画像を読み込みます。外部画像は代替テキストになります。Zennの埋め込み、表紙・奥付、印刷所ごとの入稿仕様はこの本文プレビューの対象外です。
ポートは環境変数 `PORT` と `ZENN_PORT`（既定4311）で変更できます。信頼する原稿を手元で扱うシングルユーザー向けの構成です。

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
CIはmainへのpushとPull RequestでNode.js 22.13 / 24を使って実行します。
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
`renderZenn` はフロントマターを除いた本文のHTMLを返します。`renderBookPdf` はPDFバイト列を返し、第3引数の `style` と `engine` でminitypeの設定を渡せます。

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[minitype](https://typeset.jp/explanatory/)を利用しています。minitypeには独自の利用条件があります。
