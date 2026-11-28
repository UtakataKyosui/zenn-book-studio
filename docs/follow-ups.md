# 未対応の作業

GitHub Issueに移したら、この項目を削除してください。

## minitypeのfont-caches.dbがカレントディレクトリに作られ、同時組版でロック競合する

`renderBookPdf`（packages/core）が使うminitype 0.2.0は、フォントキャッシュのSQLiteデータベースを `./font-caches.db` に固定で作成します。

- CLIを実行したディレクトリに `font-caches.db`（と `-shm`、`-wal`）が作られる
- データベースが未作成の状態で複数プロセスが同時に組版すると、`SqliteError: database is locked` で失敗する。coreの単体テストで再現した。テストは `fileParallelism: false` で回避している

データベースの場所はminitypeのオプションで変更できません。

- [ ] CLIのPDF生成をプロセス内で直列化し、同時リクエストの競合を防ぐ
- [ ] データベースの作成場所を指定できるよう、minitypeへ要望を出す。指定できるようになったら、OSのキャッシュディレクトリなどへ移す
