# 執筆補助のサーバー構成

`apps/studio/src/server/` の執筆補助（`/api/writing-assist`）の構成と、実装時に確認した Mastra 1.86 の挙動をまとめます。利用者向けの説明は `apps/studio/README.md` にあります。

## 流れ

| 依頼               | 経路                                                                                                | 主なファイル                               |
| ------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 校正（`review`）   | Agent を1回呼び、`structuredOutput` で指摘の配列を受け取る                                          | `generate-writing.ts`、`writing-review.ts` |
| 推敲（`rewrite`）  | Workflow `zenn-rewrite`（`research → draft → repair-draft → judge-draft → review → repair-review`） | `writing-workflow.ts`、`writing-judge.ts`  |
| 続き（`continue`） | Agent を1回呼ぶ                                                                                     | `generate-writing.ts`                      |

- Agent はリクエストごとに作ります。利用者の API キーをモデルに持たせるためです。Memory とツールは使いません。
- Processor（`writing-processors.ts`）はモジュールに1つだけ置き、状態を持ちません。リクエストごとの状態（目印に置き換えたブロック、取得したリンク先など）は `RequestContext` に入れます。Worker の isolate は同時に複数のリクエストを処理するためです。
- スタイルガイド（`.zenn-studio/style.md`）は `styleGuide: true` のときだけ読み、すべての呼び出しのシステム指示に加えます。

## 推敲の自己修正

Zenn 記法の目印が欠けた・重複した・展開された案は、失敗の理由（`problem`）と元の案（`rejected`）をモデルに渡して1回だけ作り直させます。作り直しても直らなければ 422 です。YAML ヘッダーを含む案は作り直さずに 422 にします。

各 step の `retries` は1回で、対象はリクエストを中断していないときの `TypeError`（fetch のネットワークエラー）だけです。認証・権限・利用枠・5xx などは `MastraNonRetryableError` にして再試行しません。

## Clef による推敲案の判定

`judge-draft` は、記法の確認を通った通常案を Workers AI の `@cf/cloudflare/clef-flash` に渡します。`state` は `{ manuscript, draft }`（目印を戻した後の本文）で、質問は `noul` 型の2問（技術的な内容を保っているか、書き足していないか）です。どちらかの確率が `judgeThreshold`（0.3）を下回ると、その理由を `problem` にして `repair` で1回作り直します。記法の修正で作り直した案（`repairs > 0`）は判定しません。どの案も作り直しは最大1回です。

判定の失敗（無料枠の超過、5xx、ネットワークエラー、読めない応答）では推敲案を通します。Worker では `env.AI`、ローカルでは `WORKERS_AI_ACCOUNT_ID` と `WORKERS_AI_API_TOKEN` から REST API を使います。どちらもなければ判定しません。

## Mastra 1.86 で確認した挙動

- 出力 Processor の `abort()` は例外にならず、`generate` の結果の `tripwire` に入ります。
- 既定のエラー Processor は 5xx を約6秒かけて3回再試行します。`errorProcessors: []` では止まらないため、`errorProcessorDefaults: false` を指定します。
- 既定のロガーは `APICallError.requestBodyValues`（原稿を含む）を `console.error` に出力します。Agent と Workflow のロガーを無効にしています。
- Workflow の失敗結果の `error` はシリアライズ済みのオブジェクトで、`instanceof` が使えません。`writing-errors.ts` の `fromWorkflowError` がフィールドから例外を作り直します。
- `structuredOutput` の `result.object` は、途中で切れた JSON を補って返すことがあります。`result.text` を厳密に解析しています。
- Claude の構造化出力は、Mastra に同梱の Anthropic プロバイダーが `output_config.format` で送ります。ツールを強制しないため、adaptive thinking と併用できます。

## 評価の状況（#44）

実モデルでの評価は未実施です。模擬応答のテストと、ローカルの workerd（Wrangler 4.140.0、互換日付 2026-09-30）で次を確認しました。

| 項目                                                 | 状況                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Worker 内での Agent・Workflow の実行                 | 確認済み（模擬応答）                                                                     |
| Worker 内でのリンク先の取得                          | ローカルの workerd から https://example.com の取得に成功。本番の Cloudflare からは未確認 |
| 思考深度ごとの時間・トークン・質                     | 未実施                                                                                   |
| 目印の保持率、422 の割合、自己修正で減る割合         | 未実施。比較の応答の `repairs` と、`elapsedMs`・`tokens`（作り直し分を含む）で測れます   |
| リンク先との食い違いの指摘、根拠のない追記           | 未実施                                                                                   |
| 180 秒のタイムアウトと 32,000 トークンの上限         | 未実施。推敲の比較は作り直しを含めて最大4回の呼び出しを 180 秒で行います                 |
| Workers Free の CPU 時間、起動時間（gzip で約1.9MB） | 未実施                                                                                   |
