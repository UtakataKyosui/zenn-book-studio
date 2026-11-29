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

## AI 執筆補助の evals を実モデルで実行する

`apps/studio/tests/server/evals/writing-live.eval.test.ts` は、まだ実モデルで実行していません。

- [ ] リポジトリのシークレットに `ANTHROPIC_EVAL_API_KEY`（OpenAI も評価するなら `OPENAI_EVAL_API_KEY`）を登録する（手順は [writing-evals.md](writing-evals.md)）
- [ ] Actions の「Writing evals」を手動実行するか、`WRITING_EVAL_API_KEY=<キー> vp run test:evals` をローカルで実行する
- [ ] 不安定なゲート（Zenn 記法の保持、`keeps-facts`）があれば、合格率（現在は全件合格の `toPass()`）、ケースのデータ、プロンプトのどれを直すか決める
