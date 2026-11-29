# AI 執筆補助の evals

`apps/studio/tests/server/evals/` は、AI 執筆補助の生成処理を Mastra のワークフローとして採点します。

| 種類                     | 実行方法                                                                            | API キー                   |
| ------------------------ | ----------------------------------------------------------------------------------- | -------------------------- |
| 台本どおりに答えるモデル | `vp run test`（CI の unit ジョブ）                                                  | 不要                       |
| 実モデル                 | `WRITING_EVAL_API_KEY=<キー> vp run test:evals`、または Actions の「Writing evals」 | 必要（利用料がかかります） |

## シークレットの登録

「Writing evals」ワークフローは、選んだモデルの提供元に応じて次のシークレットを使います。

| モデル        | シークレット名           | キーの発行元                                            |
| ------------- | ------------------------ | ------------------------------------------------------- |
| `anthropic/*` | `ANTHROPIC_EVAL_API_KEY` | [Claude Console](https://platform.claude.com/)          |
| `openai/*`    | `OPENAI_EVAL_API_KEY`    | [OpenAI Platform](https://platform.openai.com/api-keys) |

1. 評価専用の API キーを発行します。Claude Console ではワークスペース、OpenAI では Project を分けて利用上限を設定すると、評価の費用を本番の利用と区別できます。
2. リポジトリの Settings → Secrets and variables → Actions → Repository secrets で「New repository secret」を押します。
3. Name にシークレット名、Secret に API キーを入力して「Add secret」を押します。

CLI で登録する場合は、リポジトリのディレクトリで次を実行し、表示されたプロンプトにキーを貼り付けます。キーをコマンド引数に書くとシェルの履歴に残るため、プロンプトで入力してください。

```sh
gh secret set ANTHROPIC_EVAL_API_KEY
gh secret set OPENAI_EVAL_API_KEY
```

登録済みのシークレットは `gh secret list` で確認できます。値は表示されません。キーを無効にしたときは同じ名前で登録し直します。

## 実行

Actions の「Writing evals」→「Run workflow」でモデルを選んで実行します。CLI では次のように実行します。

```sh
gh workflow run evals.yml -f model=anthropic/claude-haiku-5-5
```

`workflow_dispatch` のワークフローは、既定ブランチにマージされてから実行できます。マージ前に試す場合はローカルで `vp run test:evals` を実行してください。

シークレットがない場合、ワークフローは登録すべきシークレット名を表示して失敗します。生成に失敗したケースでは、ログに `generate-writing failed (<status>): <理由>` が出ます。
