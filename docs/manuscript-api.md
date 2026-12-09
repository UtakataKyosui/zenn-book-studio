---
title: 原稿API
description: 画面とサーバーの間の /api/* の定義と、APIを変えるときの手順。
sidebar:
  order: 12
---

画面とサーバー（ローカルCLIの `src/server/handler.ts`、オンライン版の `routes/api/` と `src/cloud/api/`）の間の `/api/*` は、`apps/studio/openapi.yaml` に定義しています。[Orval](https://orval.dev/) がこの定義から `apps/studio/src/shared/api.zod.ts` にZodスキーマを生成し、両サーバーはリクエストを、画面（`src/client/lib/api.ts`）はレスポンスをこのスキーマで検証します。

- APIを変えたら `openapi.yaml` を編集し、`vp run @utakatakyosui/zenn-book-studio#generate:api` で再生成してください。生成ファイルは手で編集しません
- CIは `#check:api` で再生成し、生成ファイルが定義とずれていれば失敗します
- 検証に失敗したときは、Zodの英語のメッセージではなく、APIごとの日本語のメッセージを返します
- 画面側はAPI呼び出しをEffect（`apiEffect`）として持ち、React Queryなどからは同じ処理をPromiseにした `api` を使います

shadcn/uiの部品は `apps/studio` で `vp dlx shadcn@latest add <component>` を実行して `src/client/components/ui` に追加します。
