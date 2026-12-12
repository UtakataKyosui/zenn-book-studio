---
paths:
  - "packages/*/src/**"
  - "apps/studio/**"
  - ".changeset/**"
  - "CHANGELOG.md"
  - "**/package.json"
---

# リリースと changeset

- 利用者に見える変更（機能、不具合の修正、API・挙動の変更）は、同じ PR に changeset（`.changeset/*.md`）を 1 つ含める。作り方は `/changeset` スキルか `docs/release.md` を見る
- `pnpm changeset` は対話式なので、エージェントは使わない。`.changeset/` にファイルを直接作る
- 5 パッケージ（`@utakatakyosui/*`）は `fixed` で同じバージョンに上がる。`package.json` の `version` と `CHANGELOG.md` は手で編集しない。Version PR（`changeset-release/main`）が更新する
- 公開は、`main` で `package.json` のバージョンが上がったときに `publish.yml` が行う。Version PR の `chore: v<version> をリリースする` は自動マージの対象外で、人がマージする。マージ前に公開してよいか、確認を取る
- `v<version>` のタグは公開の後に Actions が付ける。手で push しない
- リリースが要らない変更（テスト、CI、ドキュメント、内部の整理）は changeset を足さず、PR に `no-changeset` ラベルを付ける
- push 前に `node scripts/check-changeset.mjs` で確かめる。CI の `changeset` ジョブと、Claude Code の Stop hook も同じスクリプトを使う
