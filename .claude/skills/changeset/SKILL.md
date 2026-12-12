---
name: changeset
description: 利用者に見える変更に、リリース用の changeset（.changeset/*.md）を追加する。packages/*/src や apps/studio の機能・不具合修正・API 変更を commit または PR にする前、CI の changeset ジョブや Stop hook に「changeset がありません」と言われたとき、「changeset を書いて」「CHANGELOG に載せたい」と頼まれたときに使う。
---

# changeset を追加する

このリポジトリは [Changesets](https://changesets.dev) でバージョンと `CHANGELOG.md` を管理します。
changeset を含む PR が `main` に入ると、`version-pr.yml` が「chore: v<version> をリリースする」PR を作り、それをマージすると npm に公開されてタグが付きます。
changeset に書いた文が、そのまま各パッケージの `CHANGELOG.md` に載ります。

## 手順

1. 要るかどうかを確かめます。

   ```sh
   node scripts/check-changeset.mjs
   ```

   「問題ありません」なら、ここで終わりです。足りないときは、対象のファイルが表示されます。

2. 要らない変更もあります。次のものだけなら changeset を足さず、PR に `no-changeset` ラベルを付けます。
   - テスト、CI、ドキュメント、内部のリファクタリングで、利用者から見た動作が変わらないもの
   - 依存関係の更新だけのもの（Dependabot の PR は自動で対象外です）

3. 上げる幅を決めます。5 パッケージは `fixed` で同じバージョンに上がるため、どれを書いても全部が同じ幅で上がります。幅は変更の中で一番大きいものに合わせます。

   | 幅      | 使う場面（1.0 になるまでの目安）                                      |
   | ------- | --------------------------------------------------------------------- |
   | `patch` | 不具合の修正、見た目や文言の調整、内部の改善                          |
   | `minor` | 機能の追加、API や挙動の互換性が壊れる変更                            |
   | `major` | 使わない。1.0 にするときは、人が判断する                              |

4. `.changeset/` に Markdown を作ります。`pnpm changeset` は対話式で、エージェントからは止まってしまうため、ファイルを直接書きます。ファイル名は内容がわかる英語の kebab-case にします（例: `pdf-export-font-fallback.md`）。

   ```md
   ---
   "@utakatakyosui/zenn-book-studio": patch
   ---

   PDF 出力で、日本語フォントが見つからないときに原因を表示するようにしました。
   ```

   frontmatter には、変更したパッケージを列挙します。名前は次の 5 つです。

   - `@utakatakyosui/zenn-book-core`
   - `@utakatakyosui/github-content-store`
   - `@utakatakyosui/zenn-manuscript`
   - `@utakatakyosui/zenn-book-mcp`
   - `@utakatakyosui/zenn-book-studio`

5. 本文は、利用者に伝わる言葉で 1〜2 文にします。
   - 「何ができるようになったか」「何が直ったか」を書き、ファイル名や関数名は必要なときだけ使う
   - 日本語で書く。語尾は「〜しました」「〜できるようにしました」にそろえる
   - PR 番号は書かない（`CHANGELOG.md` に PR へのリンクは載らない）

6. `node scripts/check-changeset.mjs` を再実行して通ることを確かめ、changeset を同じ PR にコミットします。

## しないこと

- `package.json` の `version` を手で書き換えない（Version PR が更新する）
- `CHANGELOG.md` を手で編集しない（0.6.0 までの履歴だけがルートにあり、以降は changeset から生成される）
- `pnpm version-packages` を、リリースしたいとき以外に実行しない

詳しい流れは `docs/release.md` を参照してください。
