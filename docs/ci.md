---
title: CI と自動マージ
description: CIのジョブと、Pull RequestとDependabotの自動マージの条件、外部設定。
sidebar:
  order: 14
---

CIはmainへのpushとPull Requestで実行します。変更されたファイルから必要なジョブを選びます。

- `test`: Node.js 22.18 / 24で `vp run -r build`、`vp check`、`vp run -r test`
- `e2e`: Node.js 24でWYSIWYG編集・保存・PDF出力のブラウザーテスト
- `package`: `scripts/verify-packages.sh` でnpmに公開する内容を検証
- `harness`: 仕様、境界、状態遷移のモデルを検証。変更の内容によらず毎回実行します。[開発ハーネス](https://utakatakyosui.github.io/zenn-book-studio/harness)を参照してください

`worker` ジョブはWorkerをビルドし、配信する1ファイルがCloudflareの上限の25 MiBを超えると失敗します。

## 自動マージ

DependabotのPull Requestは対象外です。[別の基準](#dependabotの自動マージ)で判定します。

`.github/workflows/auto-merge.yml` は、次の条件をすべて満たしたPull Requestをmerge commitでマージします。CIの完了とCodexのコメントのどちらが後でも、後から届いた側のイベントで判定します。

- `main` 向けで、draftでなく、同じリポジトリのブランチである
- 最新のコミットで、`CI` チェックが成功している
- Codexの要約コメントが、最新のコミットに対する完了済みのレビューで、指摘が1件もない

Codexの利用上限などでレビューが失敗したときや、レビューがまだ付かないときはマージしません。pushするとコミットが変わるため、Codexの再レビューを待ちます。

次の外部設定が必要です。

1. `AUTO_MERGE_TOKEN` をリポジトリのsecretに登録します。`Contents` と `Pull requests` の書き込み権限を持つfine-grained personal access token、またはGitHub Appのトークンを使います。`GITHUB_TOKEN` でマージすると `main` へのpushのワークフローが動かず、デプロイされません。
2. `main` にrulesetなどの保護を設定している場合は、このトークンの持ち主がマージできるようにします。

## Dependabotの自動マージ

`.github/workflows/dependabot-auto-merge.yml` は、次の条件をすべて満たしたDependabotのPull Requestをmerge commitでマージします。Codexのレビューは条件に含めません。
マージすると `main` のCIのあとにCloudflareへデプロイされます。npmには公開しません。

- 含まれる更新がすべて、npmの `^` と同じ範囲に収まる。メジャー更新、0.xのマイナー更新、0.0.xの更新は対象外です
- リリースノートか変更履歴に、破壊的変更の記載がない。`BREAKING CHANGE`、`feat!:`、`drop support` などの書き方を探します。Pull Requestの本文が途中で切れているときはGitHub Releasesを読み、それでも確かめられなければ対象外です。型定義の `@types/*` は、CIの型検査で確かめるため除きます
- `vite`、`vite-plus`、`vitest`、`void`、`@void/*` を含まない。ビルドとデプロイの道具で、版をそろえる作業や本番での確認が要るためです
- コミットがすべてDependabotのもので、GitHubの署名が付いている
- 変更が `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、ワークフロー、`actions.lock` だけである
- 最新のコミットで `CI` が成功し、ほかのチェックにも失敗や実行中のものがない
- 最新のコミットが今の `main` を含む。CIで通ったものと同じ内容を、マージ後にビルドしてデプロイするためです。含まないときは `@dependabot rebase` とコメントし、CIが通り直すのを待ちます
- `main` にあるバージョンのnpmへの公開が終わっている

1つのPull Requestに条件を外れる更新が1つでもあると、全体を手動で確認します。そのため `.github/dependabot.yml` では、止まりやすい更新を別のグループに分けています。
0.xのパッケージを足したときは `below-1-0` に、手動で上げるパッケージを増やしたときは `toolchain` とスクリプトの `MANUAL` に追加してください。

判定はCIが終わるたびに、開いているすべてのPull Requestに対して行います。止めた理由は、実行のSummaryに出ます。
Actionsの「Dependabot auto merge」を手動で実行すると、マージせずに判定だけを確かめられます。
特定のPull Requestを自動マージの対象から外すときは、draftにします。

[自動マージ](#自動マージ)と同じ `AUTO_MERGE_TOKEN` を使います。Actionsの更新はワークフローを書き換えるため、このトークンに `Workflows` の書き込み権限も必要です。
