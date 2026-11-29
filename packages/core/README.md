# @utakatakyosui/zenn-book-core

Zennの原稿ディレクトリ（`articles/`、`books/`）を読み書きし、ZennのHTMLと技術書典向けの本文PDFを生成するNode.jsライブラリです。Node.js 22.18以上で動作します。

```ts
import { openLibrary, renderZenn, renderBookPdf } from "@utakatakyosui/zenn-book-core";
import { openGithubLibrary } from "@utakatakyosui/zenn-book-core/github";

const library = openLibrary("./manuscripts");
library.createBook("my-book", "書名");
const id = library.createChapter("my-book", "intro", "はじめに");
const source = library.read(id);
library.save(id, source + "\n本文\n", source); // 第3引数が保存済みの内容と異なれば例外
const html = await renderZenn(library.read(id));
const pdf = await renderBookPdf(library, "my-book"); // Uint8Array
```

| API                                     | 内容                                                                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openLibrary(dir)`                      | 原稿ディレクトリを開きます。`articles/*.md`、`books/<id>/*.md`、`config.yaml`、`print.yaml` 以外のパスとシンボリックリンクは扱いません。                         |
| `library.save(id, source, original)`    | `original` が `null` なら新規作成、文字列なら現在の内容と一致する場合だけ置き換えます。                                                                          |
| `library.createBook` / `createChapter`  | 本の `config.yaml` を作り、章を `chapters` に登録します。                                                                                                        |
| `renderZenn(source)`                    | YAMLヘッダーを除いた本文を `zenn-markdown-html` でHTMLにします。                                                                                                 |
| `renderBookPdf(library, slug, options)` | `config.yaml` の章順と `print.yaml` の判型・奥付から、扉・目次・本文・奥付のPDFをTypstで組版します。`options.fontPaths` でフォントのディレクトリを追加できます。 |
| `openGithubLibrary(repo, dir?)`         | GitHubリポジトリをcloneするか、originが一致する既存の作業コピーを開きます。認証はGitのcredential helperまたはSSH agentに任せます。                               |

## PDFの組版

PDFは [Typst](https://typst.app/)（[`@myriaddreamin/typst-ts-node-compiler`](https://github.com/Myriad-Dreamin/typst.ts)）で組版します。どちらも [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) で提供されており、商用で販売する本の組版にも使えます。

- 原稿の文字はTypstの文字列リテラルとして渡すため、原稿中のTypstの記法は評価しません。原稿の生のHTMLと外部画像は出力せず、原稿ディレクトリ外の画像は読みません。
- 日本語フォントは、インストール済みのSource Han Serif JP、Noto Serif CJK JP、Hiragino Mincho ProNの順に探し、見つからなければ例外を投げます。`print.yaml` の `fontDir`（本のディレクトリからの相対パス。原稿ディレクトリ内に限る）と `options.fontPaths` のフォントも使います。
- Source Han SerifとNoto Serif CJKは [SIL Open Font License](https://openfontlicense.org/) で、販売する本のPDFにも埋め込めます。

本のフォルダーに `cover.png` があると、ローカルのPDF生成ではタイトルページの代わりにその画像を使います。画像は縦横比を保ってページ内に収めます。ブラウザ向けの `browserBook(files, slug, { cover: true })` でも同じ表紙を使え、画像のマッピングに `books/<slug>/cover.png` を追加します。呼び出し側はその画像データもコンパイラーへ渡してください。
