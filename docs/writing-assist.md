# 執筆補助のサーバー構成

`apps/studio/src/server/` の執筆補助（`/api/writing-assist`）の構成と、実装時に確認した Mastra 1.86 の挙動をまとめます。利用者向けの説明は `apps/studio/README.md` にあります。

## 流れ

| 依頼               | 経路                                                                                  | 主なファイル                               |
| ------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------ |
| 校正（`review`）   | Agent を1回呼び、`structuredOutput` で指摘の配列を受け取る                            | `generate-writing.ts`、`writing-review.ts` |
| 推敲（`rewrite`）  | Workflow `zenn-rewrite`（`research → draft → repair-draft → review → repair-review`） | `writing-workflow.ts`                      |
| 続き（`continue`） | Agent を1回呼ぶ                                                                       | `generate-writing.ts`                      |

- Agent はリクエストごとに作ります。利用者の API キーをモデルに持たせるためです。Memory とツールは使いません。
- Processor（`writing-processors.ts`）はモジュールに1つだけ置き、状態を持ちません。リクエストごとの状態（目印に置き換えたブロック、取得したリンク先など）は `RequestContext` に入れます。Worker の isolate は同時に複数のリクエストを処理するためです。
- スタイルガイド（`.zenn-studio/style.md`）は `styleGuide: true` のときだけ読み、すべての呼び出しのシステム指示に加えます。

## Workers AI

Worker では、`workers-ai/@cf/...` のモデルを `agents/models/ai-sdk` の `createAI({ binding: env.AI, collectLog: false })` で作り、Agent の `model` に渡します。`createAI` は AI SDK v7 のモデル（`LanguageModelV4`）を返し、Mastra が受け取れます。`apps/studio/src/cloud/worker.ts` だけが `agents` を読み込み、生成したモデルを `generate-writing.ts` の `workersAi` として渡します。

ローカル版には binding がないため、`apps/studio/src/server/workers-ai-rest.ts` が `createAI({ accountId, apiToken, collectLog: false })` で Cloudflare の REST API（`api.cloudflare.com/client/v4/accounts/<アカウント ID>/ai/run/<モデル>`）を呼ぶモデルを作ります。アカウント ID は `^[0-9a-f]{32}$` に合うものだけを受け付けます（URL のパスに入るため）。資格情報はリクエストごとに受け取り、保存しません。`agents` は devDependency のまま `tsdown` が `dist/server` の別チャンク（約 170 KB）に取り込み、Workers AI のモデルを選んだときだけ動的 import で読み込みます。`dist/server` は 432 KB から 604 KB になりますが、利用者に追加の依存はありません。

- API キーは使いません。`/api/writing-keys` の応答の `workersAi` で、画面がモデルを出すかを決めます。
- 思考深度は `providerOptions.cloudflare.reasoningEffort` で渡します。
- `review` の構造化出力は、`response_format: json_schema` として binding に渡ります。完了理由は `stop` に正規化され、`length` は他の提供元と同じく 422 になります。
- `collectLog: false` は binding の `gateway` オプションとして渡ります。

## 推敲の自己修正

Zenn 記法の目印が欠けた・重複した・展開された案は、失敗の理由（`problem`）と元の案（`rejected`）をモデルに渡して1回だけ作り直させます。作り直しても直らなければ 422 です。YAML ヘッダーを含む案は作り直さずに 422 にします。

各 step の `retries` は1回で、対象はリクエストを中断していないときの `TypeError`（fetch のネットワークエラー）だけです。認証・権限・利用枠・5xx などは `MastraNonRetryableError` にして再試行しません。

## Mastra 1.86 で確認した挙動

- 出力 Processor の `abort()` は例外にならず、`generate` の結果の `tripwire` に入ります。
- 既定のエラー Processor は 5xx を約6秒かけて3回再試行します。`errorProcessors: []` では止まらないため、`errorProcessorDefaults: false` を指定します。
- 既定のロガーは `APICallError.requestBodyValues`（原稿を含む）を `console.error` に出力します。Agent と Workflow のロガーを無効にしています。
- Workflow の失敗結果の `error` はシリアライズ済みのオブジェクトで、`instanceof` が使えません。`writing-errors.ts` の `fromWorkflowError` がフィールドから例外を作り直します。
- `structuredOutput` の `result.object` は、途中で切れた JSON を補って返すことがあります。`result.text` を厳密に解析しています。
- Claude の構造化出力は、Mastra に同梱の Anthropic プロバイダーが `output_config.format` で送ります。ツールを強制しないため、adaptive thinking と併用できます。

## 評価の状況（#44）

実モデルでの評価は未実施です。模擬応答のテストと、ローカルの workerd（Wrangler 4.140.0、互換日付 2026-09-30）で次を確認しました。

| 項目                                                      | 状況                                                                                                                                                                                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker 内での Agent・Workflow の実行                      | 確認済み（模擬応答）                                                                                                                                                                                                         |
| Workers AI の実モデル（gpt-oss・GLM）での校正・推敲・続き | 未実施。binding の呼び出し形（`run` の引数と `Response` の形）は模擬の binding で確認済み。ローカル版の REST 経路も、宛先の URL と `Authorization` ヘッダーを `fetch` の模擬で確認しただけで、実トークンでの呼び出しは未実施 |
| Worker 内でのリンク先の取得                               | ローカルの workerd から https://example.com の取得に成功。本番の Cloudflare からは未確認                                                                                                                                     |
| 思考深度ごとの時間・トークン・質                          | 未実施                                                                                                                                                                                                                       |
| 目印の保持率、422 の割合、自己修正で減る割合              | 未実施。比較の応答の `repairs` と、`elapsedMs`・`tokens`（作り直し分を含む）で測れます                                                                                                                                       |
| リンク先との食い違いの指摘、根拠のない追記                | 未実施                                                                                                                                                                                                                       |
| 180 秒のタイムアウトと 32,000 トークンの上限              | 未実施。推敲の比較は作り直しを含めて最大4回の呼び出しを 180 秒で行います                                                                                                                                                     |
| Workers Free の CPU 時間、起動時間（gzip で約1.9MB）      | 未実施                                                                                                                                                                                                                       |
