# 未対応の作業

GitHub Issueに移したら、この項目を削除してください。「Workers AI」の項目は、AI 執筆補助に Workers AI を加えたときに残した作業です。それ以外は、モノレポ化の前から同じ挙動の不具合です。

## zenn-manuscript: 入れ子のコンテナ（::::）とCRLFのコード例を正しく扱えない

`packages/manuscript/src/index.ts` の不具合です。

- 入れ子のコンテナ記法（外側が `::::details` … `::::`）が閉じません。`protectMarkdown` は閉じ行の `::::` を開始行として数えるため、コンテナ以降の文書末尾までが1つの保護ブロックになり、WYSIWYGで編集できなくなります。`printMarkdown` は `::::details タイトル` と `::::` をPDFにそのまま出力します。コロンの数で開始と終了を対応させてください。
- CRLFの原稿では、`printMarkdown` がコードフェンスを認識しません。`\n` で分割した各行の末尾に `\r` が残り、`fence()` の `(.*)$` が一致しないためです。PDFのコード例から `:::message` の行が消え、ファイル名表記も除かれません。`fence()` で末尾の `\r` も除いてください。

## Workers AI

オンライン版の AI 執筆補助に `AI` バインディングで Workers AI のモデルを加えた（`docs/writing-assist.md` の「Workers AI」）。次の作業が残っている。

- [ ] 利用者の絞り込みと回数制限。他の提供元は利用者の API キーに課金されるが、Workers AI は Worker を動かす Cloudflare アカウントに課金される。GitHub にログインできれば誰でも、回数の制限なしに呼べる。許可リスト（ログイン名やリポジトリ）か環境変数での無効化、1ユーザーあたりと全体の上限、上限超過時の 429 と画面の案内を決める。推敲の比較は1回の依頼で最大4回モデルを呼ぶため、数える単位も決める
- [ ] `AI` バインディングを宣言した Worker のデプロイに、現在の API トークン（Workers Scripts / Edit のみ）で足りるかの確認。`--dry-run` は権限を検証しない。`main` へのマージ後の `deploy` ジョブが403になる場合は、`docs/cloudflare-workers.md` のトークン権限を更新する
- [ ] 実モデルでの評価（#44 に追記する）。校正の JSON schema が読めるか、日本語の推敲で Zenn 記法の目印が保たれるか、本文 60,000 文字が文脈長と最大出力 32,000 トークンに収まるか。GLM-4.7 Flash が `reasoning_effort` を受け付けるかも確かめる（入力スキーマに記載がないため、いまは gpt-oss にだけ送っている）
- [ ] ローカル版で Workers AI を使えるようにする。`createAI` は `{ accountId, apiToken }` でも呼べる（Workers AI Read と AI Gateway Run の権限が必要）。入力欄にするか環境変数にするか、`agents` を `dist/server` に含めるかを決める
- [ ] 保存前チェックの AI 校正は、既定モデルが Claude のため Workers AI では自動実行されない。キー不要のモデルを既定にできるかを検討する

## 既存の軽微な不具合

- [ ] 「ファイルを作成」が保存できない名前を受け付ける。`apps/studio/src/client/lib/api.ts` の `newFilePattern` は大文字と `_` を許しますが、coreの原稿パスは `[a-z0-9._-]` だけを許します
- [ ] 目次に未登録の章ファイルや `config.yaml` が既にあると、`createChapter` / `createBook` が `EEXIST` と絶対パスをそのまま表示する
- [ ] 存在しない画像の要求に、`readAsset` が400と絶対パス付きのENOENTを返す。404にしてパスを含めない
- [ ] BOM付きの原稿で、`renderZenn` がYAMLヘッダーを本文として出力する。`splitManuscript` を使う
- [ ] `--repo` が `ssh://git@github.com/...`、`https://user@github.com/...`、SSHのホスト別名のoriginを持つ作業コピーを開けず、「owner/repo で指定してください」と誤ったエラーを出す
