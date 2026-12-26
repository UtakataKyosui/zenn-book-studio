---
title: npm への公開と依存関係の更新
description: Changesetsでのバージョン管理、バージョンを上げたときの自動公開、外部設定、Actionsとの依存関係の更新。
sidebar:
  order: 15
---

公開ワークフローは `.github/workflows/publish.yml` です。5パッケージは同じバージョンで同時に公開します。
mainで5つの `package.json` のバージョンが上がり、そのバージョンのタグ（`v<version>`）がまだないときに動きます。
5つのバージョンが一致する場合だけ、テストとパッケージ検証の後に `github-content-store`、`manuscript`、`core`、`mcp`、`studio` の順で公開し、そのコミットに `v<version>` タグを付けます。
`v<version>` タグを手でpushしたときも、同じ手順で公開します（この場合はタグを付けません）。
`pnpm pack` で `workspace:*` を実際のバージョンに置き換えたtgzを公開します。npmはまず[Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)（GitHub ActionsのOIDCトークン）で認証し、使えない場合はGitHubの `npm` environmentの `NPM_TOKEN` で認証します。公開時にはprovenanceも付与します。

次の外部設定が必要です。

1. GitHubリポジトリに `npm` environmentを作り、environment secretとして `NPM_TOKEN`（5パッケージへの公開権限を持つnpmのトークン）を登録します。必要に応じて承認者と公開可能なタグを設定します。
2. トークンを使わずに公開するには、npmの5パッケージそれぞれに、Trusted PublisherとしてこのリポジトリのGitHub Actionsを登録します。npmにログインした状態で、パッケージごとに次を実行します（初回は2FAの確認があります）。

   ```sh
   npm trust github @utakatakyosui/github-content-store --repo UtakataKyosui/zenn-book-studio --file publish.yml --env npm --allow-publish
   npm trust github @utakatakyosui/zenn-manuscript --repo UtakataKyosui/zenn-book-studio --file publish.yml --env npm --allow-publish
   ```

   `zenn-book-core`、`zenn-book-mcp`、`zenn-book-studio` も同じように登録します。登録内容は `npm trust list <パッケージ名>` で確認できます。

Trusted Publisherはnpmに存在するパッケージにしか登録できません。新しいパッケージの最初の版は `NPM_TOKEN` で公開されます。

CI/CDの定義を置くだけでは公開されません。バージョンを上げたコミットがmainに入ると公開が始まるため、公開対象の内容を確認してからマージしてください。

タグは `GITHUB_TOKEN` で作ります。タグをrulesetで保護している場合は、GitHub Actionsがタグを作れるようにします。

## Changesetsでのバージョン管理

バージョンと各パッケージの `CHANGELOG.md` は[Changesets](https://changesets.dev)で管理します。設定は `.changeset/config.json` です。`fixed` で `@utakatakyosui/*` の5パッケージを1つのグループにしているため、変更がないパッケージも含めて同じバージョンに上がります。

### changesetを追加する

利用者に見える変更（機能の追加、不具合の修正、APIの変更など）を含むPull Requestでは、changesetを1つ追加します。

```sh
pnpm changeset
```

変更したパッケージと、上げる幅（patch・minor・major）を選び、変更の内容を1〜2行で書きます。`.changeset/` に作られたMarkdownファイルも一緒にコミットします。ここに書いた文がそのまま `CHANGELOG.md` に載るため、利用者に伝わる言葉で書きます。
テストやCIだけの変更など、リリースが要らない場合は追加せず、Pull Requestに `no-changeset` ラベルを付けます。

changesetの有無は、次の3か所で同じスクリプト（`scripts/check-changeset.mjs`）が確かめます。
`packages/*` と `apps/studio` の下にあるファイルを変えているのにchangesetがないと、足りないと知らせます。テスト、E2E、フィクスチャ、開発用スクリプト、Markdownだけの変更は対象外です。

- CIの `changeset` ジョブ: Pull Requestで動き、足りないとCIが失敗するため自動マージされません。ラベルを付けたあとは、失敗したジョブを再実行してください。Dependabotと、Version PR（`changeset-release/main`）は対象外です
- Claude CodeのStop hook（`.claude/settings.json`）: 作業を終える前に、足りなければ一度だけ追加を促します
- 手元: `node scripts/check-changeset.mjs`。基準は `origin/main` で、`--base <ref>` で変えられます

Claude Codeでは `/changeset` スキル（`.claude/skills/changeset/SKILL.md`）が、手順と書き方を案内します。`pnpm changeset` は対話式のため、エージェントは `.changeset/` にファイルを直接作ります。

### リリースする

1. changesetを含むPull Requestがmainに入ると、`.github/workflows/version-pr.yml` が「chore: v<version> をリリースする」というPull Requestを作ります。たまったchangesetをもとに5つの `package.json` の `version` と `CHANGELOG.md` を更新し、changesetのファイルを消したものです。mainにchangesetが増えるたびに作り直します。
2. 内容を確かめて、このPull Requestをmainにマージします。自動マージの対象外なので、手でマージします。
3. マージすると `publish.yml` がnpmに公開し、マージしたコミットに `v<version>` タグを付けます。

Version PRは、自動マージと同じ `AUTO_MERGE_TOKEN` で作ります。`GITHUB_TOKEN` で作ったPull RequestではCIが動かないためです。
`AUTO_MERGE_TOKEN` がないときは `GITHUB_TOKEN` で作りますが、この場合はリポジトリの設定（Settings → Actions → General）で、GitHub ActionsがPull Requestを作れるようにしておく必要があります。

手元でバージョンを上げることもできます。mainから作業用のブランチを切って `pnpm version-packages` を実行し、変更をPull Requestにしてマージすれば、同じように公開されます。

MCPサーバーが名乗るバージョンは `packages/mcp/package.json` から読むため、手で書き換える必要はありません。0.6.0までの変更は、リポジトリ直下の `CHANGELOG.md` にまとめています。

## Actionsと依存関係の更新

ワークフローが使うActionsは `.github/workflows/actions.lock` でコミットに固定しています。
ワークフローの `uses:` を追加・変更したら [`gh actions-lock`](https://github.com/github/gh-actions-lock) を実行し、更新されたlockfileを一緒にコミットしてください。
`gh actions-lock --verify` で、lockfileがすべてのワークフローを網羅しているかを書き込みなしで確認できます。
Claude Codeでワークフローを編集したときは、`.claude/settings.json` のhookが `gh actions-lock` を自動で実行します。

Dependabotが毎週npmパッケージとActionsの更新PRを作ります。公開から7日たっていない版は対象外です。
基準を満たす更新PRは[自動でマージ](/ci#dependabotの自動マージ)します。
Vite+本体のバージョンは `pnpm-workspace.yaml` の `catalog` で固定しています。`vite` と `vitest` はVite+が同梱する版に合わせて上書きしているため、更新時は `vp toolchain` の表示に合わせて3つをそろえてください。
