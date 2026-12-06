# 未対応の作業

GitHub Issueに移したら、この項目を削除してください。いずれもモノレポ化の前から同じ挙動の不具合です。

## zenn-manuscript: 入れ子のコンテナ（::::）とCRLFのコード例を正しく扱えない

`packages/manuscript/src/index.ts` の不具合です。

- 入れ子のコンテナ記法（外側が `::::details` … `::::`）が閉じません。`protectMarkdown` は閉じ行の `::::` を開始行として数えるため、コンテナ以降の文書末尾までが1つの保護ブロックになり、WYSIWYGで編集できなくなります。`printMarkdown` は `::::details タイトル` と `::::` をPDFにそのまま出力します。コロンの数で開始と終了を対応させてください。
- CRLFの原稿では、`printMarkdown` がコードフェンスを認識しません。`\n` で分割した各行の末尾に `\r` が残り、`fence()` の `(.*)$` が一致しないためです。PDFのコード例から `:::message` の行が消え、ファイル名表記も除かれません。`fence()` で末尾の `\r` も除いてください。

## 公開に向けた対応（#135）の後続

- [ ] `main` の CI が失敗している。`apps/studio/tests/cloud/legal-pages.test.ts`（PR #142）が、PR #136 の `withOgp`（`HTMLRewriter` を使う）を通る Worker の `fetch` を呼ぶのに、`HTMLRewriter` を用意していない。`tests/cloud/worker.test.ts` に倣って `vi.stubGlobal("HTMLRewriter", ...)` を足す
- [ ] PR #141（GitHub App への移行）のマージ後、`welcome-permissions.tsx` の「求める権限と使い道」と `public/privacy.html` の GitHub の項を、`repo` スコープ前提から GitHub App の権限（Contents の読み書き、Metadata の読み取り）に書き換える。#141 がウェルカム画面に入れた権限の一文と重複しないよう統合する
- [ ] E2E のポートが 44310 固定。`playwright.config.ts` と `e2e/server.ts` に加えて、`book-cover.spec.ts` の `Origin` と `online.spec.ts` の PDF のテストが直接参照している。複数の worktree で並列に実行すると衝突する。環境変数でポートを指定でき、テストが `baseURL` から Origin を組み立てるようにする
- [ ] 保存前チェックの自動実行（#100）が、ローカル版の Cloudflare ログイン（#105、PR #147）に対応していない。`workersAiUsable`（`apps/studio/src/client/lib/writing-model.ts`）がオンライン版の `workersAi` だけを見ているため、ローカル版でログインしても Workers AI のモデルが開始モデルとして復元されず、自動実行もされない
- [ ] スタック PR の base を付け替える。PR #145（#121）は #143 のマージ後、PR #146（#126, #127）は #138 のマージ後に、base を `main` に変更する

## 既存の軽微な不具合

- [ ] 「ファイルを作成」が保存できない名前を受け付ける。`apps/studio/src/client/lib/api.ts` の `newFilePattern` は大文字と `_` を許しますが、coreの原稿パスは `[a-z0-9._-]` だけを許します
- [ ] 目次に未登録の章ファイルや `config.yaml` が既にあると、`createChapter` / `createBook` が `EEXIST` と絶対パスをそのまま表示する
- [ ] 存在しない画像の要求に、`readAsset` が400と絶対パス付きのENOENTを返す。404にしてパスを含めない
- [ ] BOM付きの原稿で、`renderZenn` がYAMLヘッダーを本文として出力する。`splitManuscript` を使う
- [ ] `--repo` が `ssh://git@github.com/...`、`https://user@github.com/...`、SSHのホスト別名のoriginを持つ作業コピーを開けず、「owner/repo で指定してください」と誤ったエラーを出す
