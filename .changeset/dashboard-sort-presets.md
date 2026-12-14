---
"@utakatakyosui/zenn-book-studio": minor
---

原稿一覧で、記事と本を「追加順」「公開順」から並び替えられるようにしました。既定は追加順です。公開順は frontmatter の `published_at` が新しい順で、設定がなければ `published: true` になったコミットの日付で並べます。日付が分からない原稿は最後に並びます。
