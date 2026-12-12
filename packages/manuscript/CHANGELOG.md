# @utakatakyosui/zenn-manuscript

## 0.6.1

### Patch Changes

- 6d965d9: `protectMarkdown` と `restoreMarkdown` の往復で本文が変わらないようにしました。保護マーカーの前後に空行を足さず、埋め込み・数式・サイズ付き画像の直後の本文を保護範囲に巻き込みません。`<` で始まる通常の段落とインデントされたコードは保護しません。閉じていない `$$` は段落として扱い、`token` に正規表現の記号を含められます。
