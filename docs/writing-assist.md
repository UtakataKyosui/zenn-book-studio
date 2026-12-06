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

Worker では、`workers-ai/@cf/...` のモデルを `agents/models/ai-sdk` の `createAI({ accountId, apiToken, collectLog: false })` で作り、Agent の `model` に渡します。`createAI` は AI SDK v7 のモデル（`LanguageModelV4`）を返し、Mastra が受け取れます。`apps/studio/src/cloud/worker.ts` だけが `agents` を読み込み、生成したモデルを `generate-writing.ts` の `workersAi` として渡します。

ローカル版は Node のサーバーで、`apps/studio/src/server/workers-ai-rest.ts` が `createAI({ accountId, apiToken, collectLog: false })` で Cloudflare の REST API（`api.cloudflare.com/client/v4/accounts/<アカウント ID>/ai/run/<モデル>`）を呼ぶモデルを作ります。アカウント ID は `^[0-9a-f]{32}$` に合うものだけを受け付けます（URL のパスに入るため）。資格情報はリクエストごとに受け取り、保存しません。`agents` は devDependency のまま `tsdown` が `dist/server` の別チャンク（約 170 KB）に取り込み、Workers AI のモデルを選んだときだけ動的 import で読み込みます。`dist/server` は 432 KB から 604 KB になりますが、利用者に追加の依存はありません。

- 利用者が入力した Cloudflare のアカウント ID と API トークン（Workers AI Read と AI Gateway Run）で、そのアカウントの REST API（`api.cloudflare.com`）を呼びます。利用料は利用者のアカウントに課金され、Worker を動かすアカウントには課金されません。そのため許可リストや回数制限は設けていません。
- アカウント ID とトークンは、リクエストごとに受け取るだけで、Cookie にもサーバーにも保存しません。
- オンライン版で OAuth（`CLOUDFLARE_CLIENT_ID`・`CLOUDFLARE_CLIENT_SECRET`）が設定されていれば、`/auth/cloudflare/login` でログインできます。アクセストークンとアカウント ID は、GitHub のユーザー ID ごとの暗号化 Cookie に最長1時間だけ置き、`/api/writing-keys` は `workersAi`・`cloudflareLogin`・`cloudflareAccountId` で状態を返します。手入力があればそちらを使います。実装は `apps/studio/src/cloud/cloudflare-auth.ts` です。
- 思考深度は `providerOptions.cloudflare.reasoningEffort` で渡します。
- `review` の構造化出力は、`response_format: json_schema` として REST API に渡ります。完了理由は `stop` に正規化され、`length` は他の提供元と同じく 422 になります。
- `collectLog: false` は AI Gateway のリクエストログに原稿を残さない設定です。

## 保存前チェックの自動実行

保存前チェックで「保存のたびに AI 校正を開く」を選んでいると、AI 校正のダイアログは、入力なしで送れるモデルが選ばれた時点で校正を自動で始めます。入力なしで送れるのは、そのモデルの提供元のキーが保存済みのとき、または Workers AI を Cloudflare のログインで使えるときです。どのモデルで始めるかは `apps/studio/src/client/lib/writing-model.ts` の `resolveWritingModel` が決め、入力なしで送れるかは `modelReady` が答えます。

- 最後に選んだモデルは `localStorage` の `zenn-studio:writing-model` に覚えます。覚えたモデルが使える状態なら、そのモデルで始め、自動実行の対象にします。
- 覚えたモデルが Workers AI で、この環境では使えないときは、Claude Sonnet 5.5 で始めます。
- 選んだことがなければ Claude Sonnet 5.5 で始めます。Claude のキーが未保存で Workers AI を使えるときだけ、gpt-oss-120b で始めます。
- Workers AI を使えるかどうかは `workersAiUsable` だけが判断します。いまはサーバーが `/api/writing-keys` で返す `workersAi` を見ます。ローカル版は資格情報を手で入力するため、常に使えない扱いで、自動実行しません。
- キーが未保存の提供元のモデルを選んでいるときは、自動実行しません。キーを入力して「yomiyasu・tsuzuriでチェック」を押します。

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

| 項目                                                      | 状況                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker 内での Agent・Workflow の実行                      | 確認済み（模擬応答）                                                                                                                                                                                                                  |
| Workers AI の実モデル（gpt-oss・GLM）での校正・推敲・続き | 未実施。Worker とローカル版のどちらも、REST API の宛先の URL と `Authorization` ヘッダーを `fetch` の模擬で確認しただけで、実トークンでの呼び出しは未実施                                                                             |
| Cloudflare OAuth でのログイン（`/auth/cloudflare/*`）     | 未実施。トークン交換とアカウント取得は `fetch` の模擬で確認しただけ。OAuth クライアントを登録した実環境で、OAuth トークンでの AI Gateway 経由の呼び出し（`aig.run`）を確かめる必要がある（`ai/run` の直接呼び出しは #105 で確認済み） |
| Worker 内でのリンク先の取得                               | ローカルの workerd から https://example.com の取得に成功。本番の Cloudflare からは未確認                                                                                                                                              |
| 思考深度ごとの時間・トークン・質                          | 未実施                                                                                                                                                                                                                                |
| 目印の保持率、422 の割合、自己修正で減る割合              | 未実施。比較の応答の `repairs` と、`elapsedMs`・`tokens`（作り直し分を含む）で測れます                                                                                                                                                |
| リンク先との食い違いの指摘、根拠のない追記                | 未実施                                                                                                                                                                                                                                |
| 180 秒のタイムアウトと 32,000 トークンの上限              | 未実施。推敲の比較は作り直しを含めて最大4回の呼び出しを 180 秒で行います                                                                                                                                                              |
| Workers Free の CPU 時間、起動時間（gzip で約1.9MB）      | 未実施                                                                                                                                                                                                                                |

### 実モデルを使う評価

GitHub Actions の「Writing evaluation matrix」を手動で実行し、Studio で選択できるモデルIDを指定します。Claude と OpenAI の比較はモデルを変えて同じ手順を繰り返します。評価用の API キーは提供元に応じて `ANTHROPIC_EVAL_API_KEY` または `OPENAI_EVAL_API_KEY` に登録します。実行にはモデル利用料がかかります。

ローカルで評価する場合も `WRITING_EVAL_MODEL` と `WRITING_EVAL_API_KEY` を環境変数で設定し、次のコマンドをリポジトリルートで実行します。

```sh
pnpm exec vp run -r build
WRITING_EVAL_LIVE=1 pnpm exec vp run @utakatakyosui/zenn-book-studio#test:writing-eval
```

通常のユニットテストでは採点処理だけを実行します。手動評価では、既定・low・medium・high のそれぞれで、比較付きの推敲と構造化した校正を行います。ログにはケースごとの所要時間、成否と失敗理由、推敲案ごとのトークン数・自己修正回数・記法の保持、校正の食い違い検出を JSON で出力します。各モデルで複数回実行し、422 の割合と修正なしで記法を保持できた割合を集計します。この評価の質の指標は、テストで用意した既定ポート番号の主張と Zenn ブロックに限られます。

`long_rewrite` をオンにするか、ローカルで `WRITING_EVAL_LONG=1` を設定すると、長い原稿で後半の手順と Zenn 記法が残るか、180 秒以内に完了するかを追加で確認できます。ログに記録する推敲のトークン数は、API が返す自己修正分込みの総数です。32,000 の上限は個々のモデル呼び出しの出力トークン数に適用されます。

リンク参照の比較では固定のレスポンス本文を使います。デプロイ済みの Worker からの取得を確認するには、オンライン版の執筆補助で「リンク先を参照」をオンにし、本文に公開仕様と異なる記述を含むテスト原稿を校正します。仕様の値と原稿の値が指摘に含まれることを確認します。
