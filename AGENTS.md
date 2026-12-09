# AGENTS.md

## 開発環境

- パッケージマネージャーはpnpm（`devEngines` が指定するバージョン）、ツールチェーンはVite+（`vp`）です。
- VoidのCLIはNode.js 24.22以降が必要です。ルートの `.node-version` で24を指定しています。
- Voidは `devDependencies` の `void` として入れています。コマンドは `pnpm exec void <command>` で実行します。
- `pnpm install` が `void` と `migrate-vite-cloudflare-to-void` のスキルを `.claude/skills/` と `.agents/skills/` にリンクします。リンクはGitの管理対象外です。
- `apps/studio` は現在 `cf`（Cloudflare Viteプラグイン）でデプロイしており、Voidアプリには移行していません。移行するときは `migrate-vite-cloudflare-to-void` スキルに従います。
- `.void/` と `.env` はコミットしません。

<!--injected-by-void-v1.13.1-->
## Void

- This project uses [Void](https://void.cloud), a full-stack Vite framework for Cloudflare Workers with file-based API routing, server-rendered pages, and typed backend services.
- Use Void's CLI and typed APIs. Before working with Void, read the relevant Markdown docs in `node_modules/void/docs/`; start with `guide/quickstart.md` for setup and `reference/cli.md` for commands.

<!--/injected-by-void-->
