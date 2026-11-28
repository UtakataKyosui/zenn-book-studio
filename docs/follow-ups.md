# 未対応の作業

GitHub Issueに移したら、この項目を削除してください。

## npm: 3パッケージの初回公開とTrusted Publisher登録

npmへ公開するパッケージは次の3つです。いずれもnpm上に未公開です。

- `@utakatakyosui/zenn-manuscript`（packages/manuscript）
- `@utakatakyosui/zenn-book-core`（packages/core）
- `@utakatakyosui/zenn-book-studio`（apps/studio、CLI）

`publish.yml` は `v<version>` タグで3つを `manuscript → core → studio` の順にTrusted Publishing（OIDC）で公開します。Trusted Publisherはパッケージごとに登録が必要で、未公開のパッケージには登録できません。

- [ ] 権限のある端末で、各パッケージを `pnpm pack` したtgzを `npm publish <tgz> --access public` で初回公開する（manuscript → core → studioの順）
- [ ] npmの各パッケージ設定でTrusted Publisherを登録する（GitHub Actions / owner `UtakataKyosui` / repository `zenn-book-studio` / workflow `publish.yml` / environment `npm`）
- [ ] GitHubの `npm` environmentの承認者とタグ制限を確認する
- [ ] 次のリリースで、タグのpushから公開まで通ることを確認する

手順はルートの [README.md](../README.md) の「npmへの公開」にあります。

## minitypeのfont-caches.dbがカレントディレクトリに作られ、同時組版でロック競合する

`renderBookPdf`（packages/core）が使うminitype 0.2.0は、フォントキャッシュのSQLiteデータベースを `./font-caches.db` に固定で作成します。

- CLIを実行したディレクトリに `font-caches.db`（と `-shm`、`-wal`）が作られる
- データベースが未作成の状態で複数プロセスが同時に組版すると、`SqliteError: database is locked` で失敗する。coreの単体テストで再現した。テストは `fileParallelism: false` で回避している

データベースの場所はminitypeのオプションで変更できません。

- [ ] CLIのPDF生成をプロセス内で直列化し、同時リクエストの競合を防ぐ
- [ ] データベースの作成場所を指定できるよう、minitypeへ要望を出す。指定できるようになったら、OSのキャッシュディレクトリなどへ移す
