# コントリビュートの手引き

Zenn Book Studio への Issue と Pull Request を歓迎します。

## Issue を送る

[Issue](https://github.com/UtakataKyosui/zenn-book-studio/issues/new/choose) では、内容に合うテンプレートを選んでください。

- 不具合の報告（`fix:`）: 期待と違う動作やエラー
- 機能の要望（`feat:`）: 新機能や改善の提案
- ドキュメントの指摘（`docs:`）: README や説明の誤り・不足

- 同じ内容の Issue がないか、先に検索してください
- 原稿の本文、API キー、トークンは貼らないでください

## 開発の始め方

Node.js 22.18 以上と [Vite+](https://viteplus.dev/) の `vp` コマンドを使います。セットアップとコマンドの一覧は [README.md](README.md#開発) を参照してください。

```sh
vp install
vp run dev
```

## Pull Request を送る

1. `main` から作業用のブランチを切ります。ブランチ名は `feat/…`、`fix/…`、`docs/…` のように種類で始めます。`work` ブランチの commit を含むブランチは `main` へ merge できません
2. 変更します。コードの書き方は周囲に合わせてください
3. 送る前に、次のコマンドが通ることを確認します

   ```sh
   vp run -r build && vp check && vp run -r test
   ```

4. commit メッセージは `type(scope): 内容` の形で、日本語で書きます。type は `feat`、`fix`、`docs`、`test`、`refactor`、`chore`、`ci` です。scope は `studio` のようにパッケージ名などを使います
5. `main` へ Pull Request を作り、テンプレートの項目を埋めます。関連する Issue があれば `Closes #123` と書きます

### 変更の種類ごとの注意

- API（`/api/*`）を変えるときは `apps/studio/openapi.yaml` を編集し、`vp run @utakatakyosui/zenn-book-studio#generate:api` で再生成します。生成ファイルは手で編集しません
- 画面を変えるときは、`vp run @utakatakyosui/zenn-book-studio#test:e2e` で画面を確認します
- 原稿のサンプルを変えるときは、`pnpm lint:md` と `pnpm lint:text` を通します

CI の内容は [README.md](https://utakatakyosui.github.io/zenn-book-studio/ci) を参照してください。
