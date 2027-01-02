---
title: デスクトップアプリ（試作）
description: ローカル版のStudioを、Node.jsなしで、オフラインでも使えるアプリにする手順。
sidebar:
  order: 18
---

ローカル版のStudioを、[Tauri](https://tauri.app/) で1つのアプリにまとめています。Node.jsやフォントも同梱するので、ほかに何も入れずに使えます。

まだ試作です。公開はしておらず、署名もありません。

## オフラインで使える機能

| 機能                                             | オフライン |
| ------------------------------------------------ | ---------- |
| 原稿の作成、編集、保存                           | 使える     |
| Zennと同じ見た目のプレビュー                     | 使える     |
| 本文PDFの作成と保存                              | 使える     |
| AI執筆補助                                       | 使えない   |
| 記事に埋め込んだ外部サービスのカードや動画の表示 | 使えない   |

原稿は、選んだフォルダーのファイルをそのまま読み書きします。`zenn-book-studio` コマンドと同じ原稿を使えます。

## 使い方

1. 最初の起動で、`articles` と `books` があるフォルダーを選びます。次からは、同じフォルダーを自動で開きます
2. 別のフォルダーに変えるときは、「ファイル」メニューから選びます
3. 未保存の編集があるときに閉じると、確認画面が出ます

アプリは `127.0.0.1` の43117番ポートを使います。ほかのプログラムが使っていると起動できず、その旨を表示します。

## 開発

次のものが必要です。

- リポジトリの開発環境（`pnpm install`）
- [rustup](https://rustup.rs/)。版は `apps/desktop/src-tauri/rust-toolchain.toml` で固定しています
- [TauriがOSごとに必要とするもの](https://v2.tauri.app/start/prerequisites/)

`pnpm check` はRustのテストも動かすので、これらが必要です。

```sh
pnpm moon run desktop:runtime
cd apps/desktop/src-tauri
ZENN_BOOK_RUNTIME="$PWD/runtime" cargo run
```

`desktop:runtime` は、Node.js、ビルド済みのStudio、フォントを `src-tauri/runtime/` に集めます。Studioのソースを変えたら、もう一度実行します。

### 配布物を作る

```sh
pnpm moon run desktop:runtime
cd apps/desktop
pnpm run bundle
```

動かしたOS用のものだけができます。中身がOSごとに違うため、ほかのOS向けには作れません。GitHub Actionsの「Build the desktop app」は、Linux、macOS、Windowsの3つを作ります。

### テスト

| コマンド                          | 内容                                       |
| --------------------------------- | ------------------------------------------ |
| `pnpm moon run desktop:lint`      | `cargo fmt` と `clippy`                    |
| `pnpm moon run desktop:rust-test` | 状態の遷移と、サーバーの起動、終了のテスト |
| `apps/desktop/e2e/run.sh`         | 本物のウィンドウを操作するテスト（Linux）  |
| `pnpm moon run harness:tla`       | 起動、切り替え、終了の順番をモデルで調べる |

`e2e/run.sh` には、`tauri-driver`、`WebKitWebDriver`、`xvfb`、`openbox`、`wmctrl`、`xdotool` が必要です。`KEEP_FONTS=1 apps/desktop/scripts/isolated.sh` を通すと、通信のない状態で動かせます。CIでもこの状態で確かめています。

設計の理由は `openspec/changes/add-desktop-app/design.md` にあります。

## 同梱物のライセンス

Node.js、フォント、npmの各パッケージのライセンスは、同梱物の中にあります。Rustの依存の一覧はまだ含めていないので、公開する前に追加します。
