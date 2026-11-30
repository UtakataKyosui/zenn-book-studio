# @utakatakyosui/zenn-manuscript

Zennの原稿をWYSIWYGエディタや紙面へ渡すための変換関数です。ブラウザとNode.jsの両方で動作し、依存パッケージはありません。

```ts
import {
  splitManuscript,
  protectMarkdown,
  restoreMarkdown,
  printMarkdown,
} from "@utakatakyosui/zenn-manuscript";

const { metadata, body } = splitManuscript(source);
const { markdown, blocks } = protectMarkdown(body); // Zenn独自記法を zenn-preserved ブロックへ退避
const restored = metadata + restoreMarkdown(editedMarkdown, blocks);
const forPrint = printMarkdown(source); // メッセージ・折りたたみ・埋め込みを通常の本文へ変換
```

| 関数              | 内容                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `splitManuscript` | 先頭のYAMLヘッダーと本文を分割します。ヘッダーはバイト単位で保持します。                         |
| `protectMarkdown` | `:::` ブロック、ファイル名付きコード、埋め込み、HTML・数式ブロックを保護ブロックへ置き換えます。 |
| `restoreMarkdown` | 保護ブロックを元の記法へ戻します。保護ブロックが削除・重複していれば例外を投げます。             |
| `printMarkdown`   | Web専用の記法を紙面向けの本文に変換します。コード例の中身は変換しません。                        |
| `checkSuggestion` | AIの提案にYAMLヘッダーが混入していないか、推敲でZenn記法を同じ順序で保持しているかを検証します。 |
| `notationProblem` | 検証に失敗した提案で、どの保護ブロックの目印が欠けた・重複したかを説明します。                   |

`zennNotationGuide` と `technicalEditingGuide` は、モデルに渡すZenn記法と推敲方針の説明文です。

`@utakatakyosui/zenn-manuscript/guides` は、AI執筆補助の依頼文（`writingTaskGuides`、`independentReviewGuide`）と、yomiyasu 2.5.0・tsuzuri の校正方針（`yomiyasuGuide`、`tsuzuriGuide`）です。StudioとMCPサーバーが同じ依頼文を使うために共有しています。原典のMITライセンスは `third-party/` に同梱しています。

`@utakatakyosui/zenn-manuscript/links` の `manuscriptLinks` と `researchLinks` は、本文のリンク先（公開Webページのみ）を取得してタイトルと抜粋を返します。取得したページは参照データとして扱い、`linkedPagesNotice` をモデルへの指示に添えてください。URLの形だけでは `127.0.0.1.nip.io` のようにプライベートアドレスへ解決される名前を防げないため、Nodeから呼ぶときは `researchLinks(markdown, signal, { allowHost: publicHost })` のように、`@utakatakyosui/zenn-book-core/hosts` の `publicHost` でリダイレクト先を含む各リクエストの前にDNSを確認してください。
