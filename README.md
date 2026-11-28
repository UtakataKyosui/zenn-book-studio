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
