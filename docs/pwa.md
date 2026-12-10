---
title: PWA
description: インストールとオフライン、Service Workerの更新を確かめる手順。
sidebar:
  order: 13
---

画面はインストールでき、オフラインでも開けます。[vite-plugin-pwa](https://vite-pwa-org.netlify.app/) がビルド時に `sw.js` を生成します。設定は `apps/studio/src/server/pwa.ts`、マニフェストとアイコンは `apps/studio/public` にあります。開発サーバーでは登録しません。

- 事前にキャッシュするのは、最初の画面が読み込むファイル（`index.html`、エントリのJS・CSS、マニフェスト、アイコン）だけです。遅延読み込みのチャンクと組版エンジン（`/vendor/typst/…`）は、初めて使ったときにキャッシュします
- アプリの画面は `/index.html` として保存し、オフラインの遷移でもこれを返します。オンライン版の `/` はセッションが無いとウェルカム画面（サーバー描画）を返すため、`/` を保存すると、ログアウト中に更新したときにウェルカム画面を画面として保存してしまいます。`/index.html` は、オンライン版でもローカル版でも常に `index.html` を返します
- `/api`、`/auth`、`/preview`、`/images`、`/manuscripts` はログインや開いている原稿リポジトリに依存するため、キャッシュせず、保存済みの画面でも代替しません。経路を足すときは `pwa.ts` と `tests/server/pwa.test.ts` も更新してください
- 新しい版は、開いているタブをすべて閉じた後に有効になります（`skipWaiting` しません）。未保存の原稿を持つタブを再読み込みしないためです
- 新しい版を確かめるときは、次の順で試します
  1. Studioのタブをすべて閉じて、開き直します。再読み込みだけでは、待機中の新しい版は有効になりません
  2. すぐに切り替えたいときは、開発者ToolsのApplication → Service Workersで、待機中のワーカーの `skipWaiting` を押します。「Update on reload」を有効にして再読み込みしても切り替わります
  3. それでも古いままのときは、Application → Service Workersの「Unregister」と、Application → Storageの「Clear site data」を実行してから再読み込みします
- オフラインでは画面だけが開き、原稿の読み書きは通信エラーになります
- Playwrightの `page.route` はService Workerを経由した要求を捕捉できないため、E2Eでは既定でService Workerを無効にしています。PWAの検証は `e2e/pwa.spec.ts` だけで有効にしています
