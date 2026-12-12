---
title: npm への公開と依存関係の更新
description: タグのpushによる公開手順、外部設定、Actionsとの依存関係の更新。
sidebar:
  order: 15
---

公開ワークフローは `.github/workflows/publish.yml` です。5パッケージは同じバージョンで同時に公開します。
`v<version>` タグをpushすると、タグと5つの `package.json` のバージョンが一致する場合だけ、テストとパッケージ検証の後に `github-content-store`、`manuscript`、`core`、`mcp`、`studio` の順で公開します。
`pnpm pack` で `workspace:*` を実際のバージョンに置き換えたtgzを公開します。npmはまず[Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)（GitHub ActionsのOIDCトークン）で認証し、使えない場合はGitHubの `npm` environmentの `NPM_TOKEN` で認証します。公開時にはprovenanceも付与します。

次の外部設定が必要です。

1. GitHubリポジトリに `npm` environmentを作り、environment secretとして `NPM_TOKEN`（5パッケージへの公開権限を持つnpmのトークン）を登録します。必要に応じて承認者と公開可能なタグを設定します。
2. トークンを使わずに公開するには、npmの5パッケージそれぞれに、Trusted PublisherとしてこのリポジトリのGitHub Actionsを登録します。npmにログインした状態で、パッケージごとに次を実行します（初回は2FAの確認があります）。

   ```sh
   npm trust github @utakatakyosui/github-content-store --repo UtakataKyosui/zenn-book-studio --file publish.yml --env npm --allow-publish
   npm trust github @utakatakyosui/zenn-manuscript --repo UtakataKyosui/zenn-book-studio --file publish.yml --env npm --allow-publish
   ```

   `zenn-book-core`、`zenn-book-mcp`、`zenn-book-studio` も同じように登録します。登録内容は `npm trust list <パッケージ名>` で確認できます。

3. リリース時は5つの `package.json` の `version` を同じ値に更新してコミットし、`v<version>` タグを付けてpushします。

Trusted Publisherはnpmに存在するパッケージにしか登録できません。新しいパッケージの最初の版は `NPM_TOKEN` で公開されます。

CI/CDの定義を置くだけでは公開されません。タグのpushで公開が始まるため、公開対象の内容を確認してから操作してください。

バージョン更新のコミットをmainにマージしたら、mainの最新コミットにタグを付けてpushします（例は `0.2.0` の場合）。

```sh
git checkout main && git pull
git tag v0.2.0
git push origin v0.2.0
```

## Actionsと依存関係の更新

ワークフローが使うActionsは `.github/workflows/actions.lock` でコミットに固定しています。
ワークフローの `uses:` を追加・変更したら [`gh actions-lock`](https://github.com/github/gh-actions-lock) を実行し、更新されたlockfileを一緒にコミットしてください。
`gh actions-lock --verify` で、lockfileがすべてのワークフローを網羅しているかを書き込みなしで確認できます。
Claude Codeでワークフローを編集したときは、`.claude/settings.json` のhookが `gh actions-lock` を自動で実行します。

Dependabotが毎週npmパッケージとActionsの更新PRを作ります。公開から7日たっていない版は対象外です。
Vite+本体のバージョンは `pnpm-workspace.yaml` の `catalog` で固定しています。`vite` と `vitest` はVite+が同梱する版に合わせて上書きしているため、更新時は `vp toolchain` の表示に合わせて3つをそろえてください。
