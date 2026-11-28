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

| API                                     | 内容                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `openLibrary(dir)`                      | 原稿ディレクトリを開きます。`articles/*.md`、`books/<id>/*.md`、`config.yaml`、`print.yaml` 以外のパスとシンボリックリンクは扱いません。 |
| `library.save(id, source, original)`    | `original` が `null` なら新規作成、文字列なら現在の内容と一致する場合だけ置き換えます。                                                  |
| `library.createBook` / `createChapter`  | 本の `config.yaml` を作り、章を `chapters` に登録します。                                                                                |
| `renderZenn(source)`                    | YAMLヘッダーを除いた本文を `zenn-markdown-html` でHTMLにします。                                                                         |
| `renderBookPdf(library, slug, options)` | `config.yaml` の章順と `print.yaml` の判型・奥付から、扉・目次・本文・奥付のPDFを組版します。                                            |
| `openGithubLibrary(repo, dir?)`         | GitHubリポジトリをcloneするか、originが一致する既存の作業コピーを開きます。認証はGitのcredential helperまたはSSH agentに任せます。       |

PDFの組版には [minitype](https://typeset.jp) を使い、同梱のフォントを読み込みます。minitypeは実行時のカレントディレクトリに `font-caches.db` を作成します。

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
