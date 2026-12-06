# 同梱しているサードパーティのスキル

UI デザインの改善のため、次の Claude Code 用スキルを `.claude/skills/` に（同じものを `.agents/skills/` にも）、サブエージェントを `.claude/agents/` に同梱しています。いずれも upstream のファイルをそのまま複製したもので、このリポジトリでは編集しません。更新するときは upstream から取り直してください。

| スキル                                           | 取得元（コミット）                                                                                                  | ライセンス                                                                                                                         | 用途                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `impeccable` と `.claude/agents/impeccable-*.md` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) `plugin/` の `89dd7ea`                                  | Apache-2.0（`impeccable/LICENSE`、`NOTICE.md`）                                                                                    | UI の設計・批評・監査・磨き込み（`/impeccable critique` など）                                     |
| `hallmark`                                       | [Nutlope/hallmark](https://github.com/Nutlope/hallmark) `skills/hallmark` の `04977e1`                              | MIT（`hallmark/LICENSE`）                                                                                                          | 生成っぽくない画面の設計。既存画面には `/hallmark audit <path>` のように名前を指定したときだけ使う |
| `web-design-guidelines`                          | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `skills/web-design-guidelines` の `5a37a63` | MIT（upstream は README で宣言。`web-design-guidelines/LICENSE` はこのリポジトリで追加し、著作権者は SKILL.md の `author` による） | Web Interface Guidelines に沿った UI コードのレビュー                                              |
| `gsap-*`（8 個）                                 | [greensock/gsap-skills](https://github.com/greensock/gsap-skills) `skills/` の `aed9cfd`                            | MIT（各ディレクトリの `LICENSE`）                                                                                                  | GSAP によるアニメーションの実装。Studio は今のところ GSAP を依存に含めていません                   |

## 注意

- impeccable のスクリプト（`impeccable/scripts/impeccable`）は、初回実行時に impeccable のエンジンをダウンロードし、`engine-checksums.txt` のチェックサムで検証してから使います。
- impeccable と hallmark が提供する、編集のたびに走るフック（`npx impeccable install` や `hallmark/scripts/install-hook.mjs`）は導入していません。使う場合は各自の環境で有効にしてください。
- 同梱したファイルは `vp check` のフォーマット・lint の対象外です（`vite.config.ts` の `ignorePatterns`）。
