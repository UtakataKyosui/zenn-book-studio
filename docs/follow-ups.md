# 未対応の作業

GitHub Issueに移したら、この項目を削除してください。いずれもモノレポ化の前から同じ挙動の不具合です。

## zenn-manuscript: 入れ子のコンテナ（::::）とCRLFのコード例を正しく扱えない

`packages/manuscript/src/index.ts` の不具合です。

- 入れ子のコンテナ記法（外側が `::::details` … `::::`）が閉じません。`protectMarkdown` は閉じ行の `::::` を開始行として数えるため、コンテナ以降の文書末尾までが1つの保護ブロックになり、WYSIWYGで編集できなくなります。`printMarkdown` は `::::details タイトル` と `::::` をPDFにそのまま出力します。コロンの数で開始と終了を対応させてください。
- CRLFの原稿では、`printMarkdown` がコードフェンスを認識しません。`\n` で分割した各行の末尾に `\r` が残り、`fence()` の `(.*)$` が一致しないためです。PDFのコード例から `:::message` の行が消え、ファイル名表記も除かれません。`fence()` で末尾の `\r` も除いてください。

## 既存の軽微な不具合

- [ ] 「ファイルを作成」が保存できない名前を受け付ける。`apps/studio/src/client/lib/api.ts` の `newFilePattern` は大文字と `_` を許しますが、coreの原稿パスは `[a-z0-9._-]` だけを許します
- [ ] 目次に未登録の章ファイルや `config.yaml` が既にあると、`createChapter` / `createBook` が `EEXIST` と絶対パスをそのまま表示する
- [ ] 存在しない画像の要求に、`readAsset` が400と絶対パス付きのENOENTを返す。404にしてパスを含めない
- [ ] BOM付きの原稿で、`renderZenn` がYAMLヘッダーを本文として出力する。`splitManuscript` を使う
- [ ] `--repo` が `ssh://git@github.com/...`、`https://user@github.com/...`、SSHのホスト別名のoriginを持つ作業コピーを開けず、「owner/repo で指定してください」と誤ったエラーを出す
- [ ] e2e「ローカル版は Cloudflare のクライアントが未設定なら、ログインを無効にして理由を示し、手入力を残す」（`apps/studio/e2e/studio.spec.ts`）が不安定。`openWorkersAi` で Workers AI のモデルを選んだあと、モデルが Claude のままに戻ることがあり、`Cloudflare でログイン` ボタンが見つからず失敗する。`f8c0213` でも `--repeat-each=8` で 4 回失敗した。`/api/cloudflare/status` の応答で選択が初期化される競合を疑うが、未検証
