# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けのA5 / B5本文PDFを確認するローカルCMSです。CLIで編集画面を起動します。

## 起動

Node.js 22.18以上を使います。

```sh
npx @utakatakyosui/zenn-book-studio /path/to/manuscripts
```

表示される `http://127.0.0.1:4310` を開きます。左の一覧から原稿を選んで編集し「保存」を押すと、元のファイルに反映されます。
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
npx @utakatakyosui/zenn-book-studio --repo owner/manuscripts ./manuscripts
# SSH認証を使う場合
npx @utakatakyosui/zenn-book-studio --repo git@github.com:owner/manuscripts.git ./manuscripts
```

取得先を省略すると、カレントディレクトリの下のリポジトリ名のフォルダーを使います。
未取得ならcloneし、既存フォルダーならGitのルートとoriginが指定先に一致することを確認して開きます。
privateリポジトリはGitのcredential helperまたはSSH agentで事前に認証してください。URLへのトークン埋め込みには対応しません。
編集内容はその作業コピーに保存されます。再起動時のpull、commit、pushは行いません。
更新の取得やGitHubへの反映は、変更を確認してから通常のGit操作で実施してください。

## ライブラリとして使う

原稿の読み書きとPDF生成は [`@utakatakyosui/zenn-book-core`](https://www.npmjs.com/package/@utakatakyosui/zenn-book-core)、WYSIWYG編集でZenn記法を保護する変換は [`@utakatakyosui/zenn-manuscript`](https://www.npmjs.com/package/@utakatakyosui/zenn-manuscript) として別に配布しています。別のCMSに組み込む場合はこれらを利用してください。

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
