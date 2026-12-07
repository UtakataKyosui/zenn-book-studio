---
title: CI と自動マージ
description: CIのジョブと、Pull Requestの自動マージの条件と外部設定。
sidebar:
  order: 14
---

CIはmainへのpushとPull Requestで実行します。変更されたファイルから必要なジョブを選びます。

- `test`: Node.js 22.18 / 24で `vp run -r build`、`vp check`、`vp run -r test`
- `e2e`: Node.js 24でWYSIWYG編集・保存・PDF出力のブラウザーテスト
- `package`: `scripts/verify-packages.sh` でnpmに公開する内容を検証

## 自動マージ

`.github/workflows/auto-merge.yml` は、次の条件をすべて満たしたPull Requestをsquash mergeします。CIの完了とCodexのコメントのどちらが後でも、後から届いた側のイベントで判定します。

- `main` 向けで、draftでなく、同じリポジトリのブランチである
- 最新のコミットで、`CI` チェックが成功している
- Codexの要約コメントが、最新のコミットに対する完了済みのレビューで、指摘が1件もない

Codexの利用上限などでレビューが失敗したときや、レビューがまだ付かないときはマージしません。pushするとコミットが変わるため、Codexの再レビューを待ちます。

次の外部設定が必要です。

1. `AUTO_MERGE_TOKEN` をリポジトリのsecretに登録します。`Contents` と `Pull requests` の書き込み権限を持つfine-grained personal access token、またはGitHub Appのトークンを使います。`GITHUB_TOKEN` でマージすると `main` へのpushのワークフローが動かず、デプロイされません。
2. `main` にrulesetなどの保護を設定している場合は、このトークンの持ち主がマージできるようにします。
