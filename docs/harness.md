---
title: 開発ハーネス
description: moonでまとめた検査と、OpenSpec、AEL、sTLA+、TLA-ts、react-tlaの使い方。
sidebar:
  order: 17
---

仕様、境界、状態の遷移を確かめる検査を、[moon](https://moonrepo.dev/) のタスクにまとめています。手元とCIで同じタスクを動かします。

## 準備

Node.js 24と、`package.json` の `devEngines` が指定するpnpmを使います。

```sh
pnpm install
pnpm check:harness
```

AELとsTLA+は、最初に使うときに `harness/.tools/` へ入ります。LinuxとmacOSの、x64とarm64に対応しています。Windowsではこの2つをWSL 2で動かしてください。

## タスク

| コマンド                   | 内容                                                 |
| -------------------------- | ---------------------------------------------------- |
| `pnpm check`               | lintと型検査、単体テスト、ハーネスの検査をすべて実行 |
| `pnpm check:harness`       | ハーネスの検査だけを実行                             |
| `pnpm moon run studio:dev` | 依存パッケージをビルドして、CMSの開発サーバーを起動  |
| `pnpm moon run :build`     | 全パッケージをビルド                                 |
| `pnpm moon run core:test`  | 1つのパッケージだけをテスト                          |

moonは、入力が変わっていないビルドとテストに前回の結果を使います。`vp run` のコマンドも、これまでどおり使えます。

## 検査

| タスク              | 道具                                               | 確かめること                             |
| ------------------- | -------------------------------------------------- | ---------------------------------------- |
| `harness:openspec`  | [OpenSpec](https://github.com/Fission-AI/OpenSpec) | `openspec/` の仕様と変更の提案の形式     |
| `harness:ael`       | [AEL](https://github.com/0xff-ai/ael)              | `.ael/` で禁止した依存がコードにないこと |
| `harness:tla`       | [sTLA+](https://github.com/vjeux/stlaplus)         | `specs/tla/` のTLA+のモデル              |
| `harness:tla-ts`    | [TLA-ts](https://github.com/aidenybai/tla-ts)      | `specs/tla/` のTypeScriptのモデル        |
| `harness:react-tla` | [react-tla](https://github.com/kitten/react-tla)   | 画面が頼りにしているReactの動き          |

sTLA+とTLA-tsは、わざと壊したモデルの違反を見つけられるかを先に調べます。

### 使い分け

- 新しい機能や動作の変更は、`openspec/changes/` に提案を書いてから始めます
- 順番や同時の操作で壊れうる処理は、`specs/tla/` にモデルを置きます。書き方は [specs/tla/README.md](https://github.com/UtakataKyosui/zenn-book-studio/blob/main/specs/tla/README.md) を参照してください
- コードを編集する前に、`pnpm ael contract <ファイル>` でそのファイルの決まりを確かめます
- 画面で新しいReactの機能を使うときは、`harness/react-models.json` にモデルを足します。`pnpm --filter zenn-book-harness exec react-tla find <API名>` で探せます

手元でコミットしていない `.ael/` の変更があると、`harness:ael` は終了コード3で止まります。内容を確かめてコミットすると通ります。Pull Requestでは、レビューで人が確かめる前提で受け入れます。

## 道具の版を上げる

- **AELとsTLA+**: `harness/tools.json` の版と、4つの環境のチェックサムを書き直します
- **OpenSpec**: `package.json` の版を上げてから、`pnpm openspec update` でスキルも作り直します
- **react-tla**: 対応するReactの版が決まっています。画面のReactを上げるときは、`harness/package.json` もそろえます。対応する版がまだないと、検査が失敗します
- **TypeScript**: react-tlaが6系を必要とするため、`harness` だけ6系を使います
