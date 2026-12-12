# AGENTS.md

## 開発環境

- パッケージマネージャーはpnpm（`devEngines` が指定するバージョン）、ツールチェーンはVite+（`vp`）です。
- VoidのCLIはNode.js 24.22以降が必要です。ルートの `.node-version` で24を指定しています。
- Voidは `devDependencies` の `void` として入れています。コマンドは `pnpm exec void <command>` で実行します。
- `pnpm install` が `void` と `migrate-vite-cloudflare-to-void` のスキルを `.claude/skills/` と `.agents/skills/` にリンクします。リンクはGitの管理対象外です。
- `apps/studio` はVoidアプリです。デプロイは `pnpm run deploy`（`void deploy --platform cloudflare`）で行います。`vp dev` はローカルの原稿用の開発サーバーで、`middleware/` は動きません。
- `.void/` と `.env` はコミットしません。

<!--injected-by-void-v1.13.1-->
## Void

- This project uses [Void](https://void.cloud), a full-stack Vite framework for Cloudflare Workers with file-based API routing, server-rendered pages, and typed backend services.
- Use Void's CLI and typed APIs. Before working with Void, read the relevant Markdown docs in `node_modules/void/docs/`; start with `guide/quickstart.md` for setup and `reference/cli.md` for commands.

<!--/injected-by-void-->

## リリース

- バージョンと `CHANGELOG.md` は Changesets で管理します。5 つの `@utakatakyosui/*` パッケージは同じバージョンで上がります。
- 利用者に見える変更（`packages/*` と `apps/studio` の機能・不具合修正・API 変更。テストと Markdown だけの変更は除く）は、同じ PR に `.changeset/*.md` を 1 つ含めます。書き方は `.claude/skills/changeset/SKILL.md` を見てください。`pnpm changeset` は対話式なので、ファイルを直接作ります。
- リリースが要らない変更は、PR に `no-changeset` ラベルを付けます。
- `package.json` の `version` と `CHANGELOG.md` は手で編集しません。`main` の changeset から、`version-pr.yml` が Version PR を作ります。これをマージすると npm に公開され、タグが付きます。公開前に、人の確認を取ってください。
- push の前に `node scripts/check-changeset.mjs` を実行します。CI の `changeset` ジョブも同じスクリプトを使います。
