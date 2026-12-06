# Cloudflare WorkersのオンラインCMS

オンライン版は、各ユーザーがGitHubにログインし、原稿リポジトリと保存先ブランチを指定して使います。
原稿はGitHubに保存し、PDF組版とZenn記法のプレビューはブラウザ内で実行します。別のPDFサーバーやDocker環境は不要です。
ローカルCLIは従来どおり利用できます。

## 構成

- Cloudflare Workers（Static Assets）: Reactの編集画面、Typst Wasm、日本語フォントを配信します。
- Worker: すべてのリクエストを受け、GitHub OAuthと、原稿・画像の読み書きを担当します。保存時にコミットし、章と目次は一度に更新します。
- ブラウザ: ZennのMarkdown変換でプレビューし、Typst Wasmで本をPDFへ組版します。組版はWeb Workerで実行し、終了・失敗・タイムアウト時に破棄します。

PDF用の原稿と画像は同じGitコミットのスナップショットから取得します。
ブラウザへGitHubのアクセストークンは返しません。ローカルファイルへのアクセスも必要ありません。

## GitHub OAuth App

[GitHubのOAuth Apps設定](https://github.com/settings/developers)でアプリを登録します。

| 項目                       | 値                              |
| -------------------------- | ------------------------------- |
| Homepage URL               | 公開するWorkerのHTTPSオリジン   |
| Authorization callback URL | 同じオリジンの `/auth/callback` |

Client IDとClient secretをWorkerのSecretへ設定します。秘密情報を `VITE_` 変数に入れないでください。
ログインにはstateとPKCEを使います。スコープは `repo offline_access` です。
`repo` は非公開リポジトリも含む広い権限なので、利用者が認可画面で確認します。組織のリポジトリでは管理者の承認が必要になる場合があります。

セッションは最長8時間です。更新トークンは保持せず、期限が切れたら再ログインします。
ログアウトはブラウザのセッションCookieを削除します。GitHub側の認可を取り消す場合は、GitHubのSettings → Applicationsからアプリの認可を取り消します。

## Workerの設定

次をWorkerのSecretに設定します。`apps/studio/cloudflare.config.ts` で `bindings.secret()` として宣言しているため、デプロイしても設定済みの値は消えません。
ダッシュボード（Settings → Variables and Secrets）か、`cf workers secrets update`（一括は `cf workers secrets bulk-edit`）で設定します。

| 変数                   | 内容                                         |
| ---------------------- | -------------------------------------------- |
| `APP_ORIGIN`           | 公開先のHTTPSオリジン。末尾の `/` は付けない |
| `GITHUB_CLIENT_ID`     | OAuth AppのClient ID                         |
| `GITHUB_CLIENT_SECRET` | OAuth AppのClient secret                     |
| `SESSION_SECRET`       | 32文字以上のランダムな暗号化鍵               |

`RENDER_URL` や `RENDER_TOKEN` は不要です。

### Cloudflare にログイン（任意）

AI 執筆補助で Workers AI を使うとき、アカウント ID と API トークンを入力する代わりに、Cloudflare の OAuth でログインできます。次の2つの Secret を設定したときだけ、画面に「Cloudflare にログイン」が出ます。未設定ならこれまでどおり手入力です。

| 変数                       | 内容                                         |
| -------------------------- | -------------------------------------------- |
| `CLOUDFLARE_CLIENT_ID`     | Cloudflare の OAuth クライアントの Client ID |
| `CLOUDFLARE_CLIENT_SECRET` | 同じクライアントの Client secret             |

1. Cloudflare ダッシュボードの Manage Account → OAuth clients → Create client、または `cf iam oauth-clients create` で、認可コードフローのクライアントを作ります。Token authentication method は `client_secret_basic`、Redirect URL は `<APP_ORIGIN>/auth/cloudflare/callback` です（GitHub 用の `/auth/callback` とは別です）。作成には「OAuth Clients: Write」権限のトークンが必要で、`cf auth login` のログインでは 403 になります。
2. スコープは `ai.read`、`aig.run`、`account-settings.read` を登録します。`ai.read` が Workers AI の実行、`aig.run` が AI Gateway の Run、`account-settings.read` がログイン後のアカウント ID の取得に必要です。`account-settings.read` がないと、アカウントの一覧が空で返り、ログインに失敗します。スコープの一覧は `GET https://api.cloudflare.com/client/v4/oauth/scopes` で確認できます。
3. Client ID と Client secret を、`cf workers secrets update <名前> --worker zenn-book-studio --text <値>` で Worker の Secret に設定します。

要求するスコープは上の3つが既定です。別のスコープで登録したクライアントを使う場合だけ、スペース区切りの `CLOUDFLARE_OAUTH_SCOPES` で上書きできます。上書きする変数は `cloudflare.config.ts` では宣言していないため、デプロイで消えます。必要なら宣言を追加してください。

- ログインは別タブで開きます。完了すると、元の画面でアカウント ID と API トークンの入力が不要になります。
- アクセストークンは、ログイン中の GitHub アカウントごとに暗号化した Cookie（`__Host-studio-cloudflare-<ユーザー ID>`）へ入れます。ブラウザの JavaScript には返しません。更新トークンは使わず、有効期間は最長1時間です。切れたら、もう一度ログインします。
- 同意画面で選んだアカウントのうち、最初の1件を使います。利用料はそのアカウントに課金されます。
- 手入力した資格情報があれば、そちらを優先します。
- ローカル版は OAuth のコールバックを持たないため、ログインは使えません。
- 新しいクライアントは非公開で、作成したアカウントのメンバーだけが認可できます。他の人にも使わせるには、クライアントを公開にします。公開には、クライアント URL のドメイン所有確認（DNS の TXT レコード）が必要です。`*.workers.dev` では TXT レコードを設定できないため、独自ドメインで公開します。

### Workers AI

AI 執筆補助の Workers AI のモデルは、Worker の `AI` バインディングを使いません。利用者が画面で入力した Cloudflare のアカウント ID と API トークンで、そのアカウントの REST API を呼びます。Worker に設定する Secret や binding はなく、利用料は利用者自身のアカウントに課金されます。

- 入力された資格情報は保存せず、リクエストごとに使います。API トークンには「Workers AI」の Read と「AI Gateway」の Run の権限が必要です。料金と無料枠は [Workers AI の料金](https://developers.cloudflare.com/workers-ai/platform/pricing/) を確認してください。
- 呼び出しは AI Gateway（既定のゲートウェイ `default`）を通ります。原稿をリクエストログに残さないよう `collectLog: false` を付けています。ゲートウェイ側の設定は変更しません。
- 使えるモデルは `@cf/openai/gpt-oss-120b`、`@cf/openai/gpt-oss-20b`、`@cf/zai-org/glm-4.7-flash`、`@cf/zai-org/glm-5.3`、`@cf/qwen/qwen3.8-27b`、`@cf/google/gemma-4-26b-a4b-it`、`@cf/deepseek-ai/deepseek-v4.1-flash-1017` です。いずれも文脈長 128,000 トークン以上で、Zero data retention の対象です。追加するときは `apps/studio/openapi.yaml` の `model` に `workers-ai/<モデル ID>` を足し、`vp run @utakatakyosui/zenn-book-studio#generate:api` で `src/shared/api.zod.ts` を再生成します。
  `SESSION_SECRET` を変更すると既存セッションは無効になります。
  CookieはSecure・HttpOnly・SameSite=Laxで、GitHubトークンはAES-GCMで暗号化します。
  書き込みAPIは同一OriginのJSONリクエストだけを受け付けます。

`APP_ORIGIN` と異なるオリジンへのリクエストは403になります。
たとえば `<version-prefix>-<worker-name>.<subdomain>.workers.dev` 形式の[バージョンURL](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)も対象です。
別の環境で動作確認する場合は、その環境専用のOAuth AppとSecretを用意し、`APP_ORIGIN` を確認先の固定オリジンに合わせます。
互換日付は `apps/studio/cloudflare.config.ts` で `2026-11-29` を指定しています。この日付では、Mastra の実行に必要な Node.js 互換機能が既定で有効になります。
原稿・画像を配信するすべてのルートをWorkerが認証します。`cloudflare.config.ts` の `assets.runWorkerFirst: true` を外さないでください。外すと、静的ファイルとして一致したパスが認証なしで返ります。
利用規約（`/terms`）とプライバシーポリシー（`/privacy`）は、ログイン前にも読めるよう、`apps/studio/public/` の `terms.html`・`privacy.html` を静的アセットとして認証なしで返します。運営者や連絡先を変える場合は、この2つのファイルを編集します。

## セキュリティヘッダー

Workerは全てのレスポンスに次のヘッダーを付けます。実装は `apps/studio/src/cloud/security-headers.ts` です。ローカルCLIはHTTPで配信するため、ここで付けるHSTSの対象外です。

- `Content-Security-Policy`: 同一オリジンを基本に、Wasm・Web Worker・Zennの埋め込み・意味検索のモデル取得だけを許可します。
- `Strict-Transport-Security`: `max-age=31536000` です。
- `Permissions-Policy`: カメラ、マイク、位置情報、決済、USB、加速度・ジャイロ・磁気センサーを無効にします。
- `X-Content-Type-Options`: `nosniff` です。
- `Referrer-Policy`: `same-origin` です。

CSPには `frame-ancestors 'none'` を含め、他サイトのiframeへの埋め込み（クリックジャッキング）を防ぎます。
`script-src` に `unsafe-eval` と `unsafe-inline` は許可しません。許可するのはTypstの `wasm-unsafe-eval` と、Vditorのアイコン用インラインスクリプトのハッシュだけです。
Vditorを更新すると `tests/cloud/security-headers.test.ts` が失敗するので、ハッシュを新しいアイコンファイルのものへ更新してください。
Typstの組版は `new Function` を使うため、`vite.config.ts` の `typstWithoutEval` でビルド時に置き換えています。
意味検索はモデルを `huggingface.co` と `hf.co` から、ONNX Runtimeを `cdn.jsdelivr.net` から取得するため、`connect-src` と `script-src` に許可しています。
ZennプレビューのiframeはCSPを継承するため、`img-src` は `https:`、`frame-src` は `https://embed.zenn.studio` を許可します。
自前の `Content-Security-Policy` を持つレスポンスは、そのまま返します。

### CSP_MODE

環境変数 `CSP_MODE` でCSPを強制するか、報告だけにするかを切り替えます。`apps/studio/cloudflare.config.ts` で `bindings.secret()` として宣言しているため、デプロイしても設定済みの値は消えません。

- 未設定、または `report-only` 以外: `Content-Security-Policy` で強制します（既定）。
- `report-only`: 全体を `Content-Security-Policy-Report-Only` で報告するだけにします。`frame-ancestors 'none'` だけは強制します。

Report-Onlyでは `frame-ancestors` が適用されないため、クリックジャッキングの防止は強制のまま残しています。
新しい機能を追加する前など、ブロックされる可能性を確認したいときは、一時的に `report-only` を設定します。`cf workers secrets update CSP_MODE --worker zenn-book-studio --text report-only` で切り替え、確認後は `--text enforce` で強制へ戻します。

### 違反の見つけ方

ブラウザの開発者ツールのConsoleに、`Refused to ...` または `[Report Only] Refused to ...` と、違反したディレクティブが表示されます。
Web Workerの違反は、開発者ツールで対象のWorkerを選んで確認します。

E2Eは、オンライン版と同じCSPをローカルサーバーに付けて実行します。`apps/studio/e2e/fixtures.ts` がConsoleのCSP違反を集め、1件でもあればテストを失敗にします。
CSPを変えたら `vp run @utakatakyosui/zenn-book-studio#test:e2e` を実行してください。

## ビルドと配信

Node.js 22.18以上とVite+を用意し、リポジトリルートから実行します。

```sh
vp install
vp run @utakatakyosui/zenn-book-studio#build:worker
```

このタスクは `apps/studio` で `cf build` を実行します。`cf build` はVite+の `vp build` を呼び、Cloudflare Vite pluginがBuild Outputを `apps/studio/.cloudflare/output/v1` に書きます。
`workers/default/bundle/index.js` がWorker本体、`workers/default/assets/` が静的ファイルです。
Worker本体を公開しないよう、`assets/` の外に置いています。`dist/client` や `dist/server` はデプロイしないでください。
ビルド後、`apps/studio` で `vp exec cf deploy --prebuilt --mode production` を実行します。Viteのビルドは `production` モードを記録するため、`--mode production` が必要です。`--dry-run` を付けると、アップロードせずに検証だけ実行します。
設定は `apps/studio/cloudflare.config.ts`、ビルドの設定は `apps/studio/vite.config.ts` と `apps/studio/scripts/cloudflare-worker.ts` です。
[Static Assets](https://developers.cloudflare.com/workers/static-assets/)の `notFoundHandling` は `single-page-application` にしています。

npmパッケージ用の画面は `vp build --mode package` で `dist/client` に出力します。それ以外の `vp build`（`cf build` を含む）はCloudflare用のビルドです。開発サーバーとテストでは、Cloudflare Vite pluginを使いません。

執筆補助のMastra Agentを含め、Workerは1つの `index.js`（約6.4MB、gzipで約1.7MB）にまとめます。移行時の基準はgzipで3MiB以内です。`--dry-run` の `Total Upload` にあるgzipサイズで確認できます。
Mastraが任意で読み込む `xxhash-wasm`（Memoryのsemantic recall用）とChat SDK（`chat` など）はWorkerで使わないため、ビルド時に呼ぶと失敗するスタブへ差し替えます。
デプロイ時に解決できないimportがあると止まるため、ビルド後に `index.js` にパッケージ名のimportが残っていればビルドを失敗させます。DOMのない環境で `index.js` を読み込めることも確認します。

### Wasmと日本語フォント

Typstのブラウザ用パッケージは、Node版と同じ0.7.0に固定しています。
日本語フォントはNoto Serif JPのRegularとBoldを同梱します。
フォントはNoto CJKの固定コミットからビルド時に取得し、SHA-256を照合してからコピーします。
ライセンスも配信ディレクトリへコピーします。フォントのバイナリやキャッシュはGitへ追加しません。

Wasm本体は約27MiBで、Workers Static Assetsの1ファイル25MiB上限を超えるため、ビルド時に2分割します。
ブラウザが同一オリジンから両方を取得し、結合して初期化します。日本語フォントは2書体で約12MiBです。
初回のPDF生成時にこれらを読み込み、バージョン付きURLでブラウザにキャッシュします。
編集画面の初回表示ではWasm・日本語フォントを読み込みません。

Typst・typst.tsはApache-2.0、NotoフォントはSIL Open Font License 1.1です。販売する本の組版にも利用できます。
オンライン版は同梱フォントを使用します。`print.yaml` の `fontDir` を使う原稿は、その設定を削除して開いてください。

## GitHub Actionsからのデプロイ

`worker` ジョブがBuild Output（`apps/studio/.cloudflare/output`）を作り、`cf deploy --prebuilt --mode production --dry-run` で検証します。
`main` へのpushでCIが全て成功すると、`deploy` ジョブがそのBuild Outputを `cf deploy --prebuilt --mode production` でProductionへデプロイします。
プルリクエストやマージキューではデプロイしません。
`deploy` ジョブはリポジトリをチェックアウトせず、`cf` のバージョンは `1.0.0-rc.6` に固定しています。

GitHubのリポジトリに次を設定します。`deploy` ジョブは `production` Environmentで実行されるため、シークレットはそのEnvironmentに登録します。

| 名前                    | 種類   | 内容                                                        |
| ----------------------- | ------ | ----------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Secret | 権限が「Account / Workers Scripts / Edit」だけのAPIトークン |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | CloudflareのアカウントID                                    |

デプロイで `403 Forbidden` が出た場合は、[Cloudflare APIトークン](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)の対象アカウントを確認します。
`CLOUDFLARE_ACCOUNT_ID` のアカウントを対象に含め、そのアカウントに対してWorkers ScriptsのEdit権限を付与します。
`401 Unauthorized`（`[10000] Authentication error`）は、トークン自体が拒否された状態です。トークンの期限切れ・失効・再生成、または別のトークンの貼り付けが原因です。Cloudflareの「My Profile → API Tokens」でトークンの状態と有効期限（End date）を確認し、必要なら新しく発行して `production` Environmentの `CLOUDFLARE_API_TOKEN` を更新します。
`production` Environmentのシークレットは、リポジトリのシークレットより優先されます。両方に同じ名前がある場合は、`production` 側を更新してください。
GitHubの `production` Environmentに設定した値を修正したら、最新の `main` を対象にデプロイを実行します。
CI成果物の保持期間は1日です。期限切れの場合は最新の `main` のコードをビルドし、上記の手順でデプロイします。

Worker名は `cloudflare.config.ts` の `name`（`zenn-book-studio`）です。初回のデプロイで作成されます。上の「Workerの設定」の変数・Secretは、初回デプロイ後に設定してください。

## 動作確認

1. 未ログインで `/api/library`、`/api/book-snapshot`、`/images`、`/manuscripts` が401を返すことを確認します。3で原稿を作成した後は実際の画像URLでも確認します。
2. GitHubでログインし、テスト用の原稿リポジトリとブランチを開きます。READMEなどがコミット済みのブランチが必要です。
3. 本と章を作り、GitHubで章と目次が同じコミットにあることを確認します。
4. Markdownを保存し、別の画面で同じ原稿を書き換えた場合は古い内容で上書きできないことを確認します。
5. Zenn記法プレビューと、日本語・画像・複数章を含むPDFの生成・ダウンロードを確認します。
6. ログアウト後、1と同じURLに加え、実際の `/images/…` と `/manuscripts/…` のURLへキャッシュを無効にしてアクセスし、401を確認します。
7. `curl -I <APP_ORIGIN>/` で、`Content-Security-Policy`（`frame-ancestors 'none'` を含む）、`Strict-Transport-Security`、`Permissions-Policy` が付くことを確認します。

公開URLが変わる場合は、同じWorkerのHTTPSオリジンをGitHub OAuth AppのHomepage URLと `APP_ORIGIN` に設定し、Authorization callback URLをそのオリジンの `/auth/callback` に更新します。切り替え先ですべての動作確認が通った後に、旧Pagesプロジェクトを削除します。

保存すると指定ブランチへ直接コミットします。Zenn連携ブランチの場合、公開設定に応じてZennの公開にも反映されます。
保護ブランチに直接コミットできない場合は編集用ブランチを指定し、GitHubでPull Requestを作成してください。
ブラウザへ取得済みの原稿やダウンロード済みPDFは、ログアウト後も利用者の端末に残ります。

## 制約

- モダンブラウザのWebAssembly・Web Workerが必要です。組版速度と扱える本の大きさは利用端末に依存します。2分以内に終わらない場合はWorkerを終了してエラーを表示します。
- Zennプレビューは静的HTMLです。CLIの画面やJavaScriptを使う埋め込みの完全再現には対応しません。プレビューはsandboxとCSPでスクリプトを禁止します。
- 画像は既存リポジトリから読み込みます。アップロードUIはありません。PNG・JPEG・GIF・WebPに対応します。
- PDFにはMarkdownの画像参照（参照形式を含む）を収集して組み込みます。外部画像は既存のPDF変換と同じく代替テキストになります。
- 原稿は1ファイル4MiB以下、PDF用の原稿・画像は合計約4MiB以下です。GitHubのファイル一覧が途中で打ち切られる巨大リポジトリは拒否します。
- GitHub APIとWorkersのリクエスト制限が適用されます。大きな本では[Workersの料金・制限](https://developers.cloudflare.com/workers/platform/limits/)を確認してください。
- リポジトリ設定から既存のリモートブランチを選択できます。直接入力とデフォルトブランチも使えます。空リポジトリの初期コミットは作成しません。

## 原稿リポジトリを選ぶ

GitHubログイン後、書き込み可能なリポジトリを更新順に一覧表示します。
Zennの記事管理用のリポジトリを名前で絞り込み、選択して「開く」を押してください。
一覧にない場合は「さらに読み込む」、または `owner/repo` の直接入力を使えます。
編集開始後は左サイドバー下の「設定」から保存先の確認・切り替え・ログアウトを行えます。
