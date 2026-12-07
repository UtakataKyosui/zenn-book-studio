---
title: Zenn Book Studio
description: Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けの本文PDFを確認するCMSのドキュメント。
---

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けの本文PDFを確認するCMSです。ローカルで動かす版と、Cloudflare Workersで動かすオンライン版があります。

セットアップとコマンドの一覧は [リポジトリのREADME](https://github.com/UtakataKyosui/zenn-book-studio#開発) にあります。

## 使う

- [Markdown と日本語の校正](/proofreading): 保存前チェックと原稿チェック
- [AI執筆補助](/writing-assist): Workers AI での校正・推敲・続きの生成
- [Cloudflare Workersで使う](/cloudflare-workers): オンライン版のデプロイと運用

## 開発する

- [原稿API](/manuscript-api): OpenAPI定義とZodスキーマの再生成
- [PWA](/pwa): Service Workerの更新の確かめ方
- [CI と自動マージ](/ci)
- [npm への公開と依存関係の更新](/release)
- [UI デザイン用の Claude Code スキル](/contributing)
