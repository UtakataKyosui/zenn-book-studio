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
