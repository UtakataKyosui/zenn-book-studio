# Cloudflare WorkersのオンラインCMS

オンライン版は、各ユーザーがGitHubにログインし、原稿リポジトリと保存先ブランチを指定して使います。
原稿はGitHubに保存し、PDF組版とZenn記法のプレビューはブラウザ内で実行します。別のPDFサーバーやDocker環境は不要です。
Claude CodeなどのMCPクライアントから使えるリモートMCPエンドポイント（`/mcp`）も同じWorkerにあります。
ローカルCLIは従来どおり利用できます。

## 構成

- Cloudflare Workers（Static Assets）: Reactの編集画面、Typst Wasm、日本語フォントを配信します。
- Worker: すべてのリクエストを受け、GitHub Appのログインと、原稿・画像の読み書きを担当します。保存時にコミットし、章と目次は一度に更新します。エントリは Void の `apps/studio/middleware/01.worker.ts` で、OAuth 2.1の認可サーバーとリモートMCP（`/mcp`）もここで処理します。
- ブラウザ: ZennのMarkdown変換でプレビューし、Typst Wasmで本をPDFへ組版します。組版はWeb Workerで実行し、終了・失敗・タイムアウト時に破棄します。

PDF用の原稿と画像は同じGitコミットのスナップショットから取得します。
ブラウザへGitHubのアクセストークンは返しません。ローカルファイルへのアクセスも必要ありません。

### 読み込みとキャッシュ

GitHub APIへの往復を減らし、待ち時間を短く見せるために、次のようにしています。

- Worker: blobは生のメディアタイプ（`application/vnd.github.raw+json`）で取得し、base64を経ずにバイト列のまま受け取ります。取得したblobは、Workerのインスタンスのメモリへblob SHAごとに保存します（最大24MiB、古いものから破棄）。SHAは内容のハッシュなので、変わっていない原稿は再取得せず、変わった原稿だけを取得します。KVやディスクには書きません。
- Worker: リクエストのたびにブランチのrefを読みますが、コミットからツリーの一覧を引く結果は、同じくインスタンスのメモリへコミットSHAごとに保存します（最大32件、ツリーの項目数で合計約6万5千件まで、古いものから破棄）。コミットもツリーも内容のハッシュで決まるため、ブランチが動いていなければ、GitHub APIの呼び出しはrefの1回だけです。大きすぎて一覧が途中で切れたツリーは保存せず、毎回 `413` を返します。
- `GET /api/library` は、読む予定の原稿（`articles/*.md`、`books/*/config.yaml`、条件を満たす `package.json`）のうちキャッシュにないblobを、GitHub GraphQL API（`POST /graphql`）でblob SHAを指定してまとめて取得します。1回の問い合わせは50件、合計2MiBまでです。WorkerはGitHubへの同時接続が6本までなので、原稿ごとにREST APIを呼ぶより往復が少なくなります。GraphQLの失敗、見つからないblob、バイナリ、`text` が `null` の大きなblob、内容がblob SHAと一致しないテキスト（BOMや不正なUTF-8が変わった場合など）は、従来どおりREST APIで1件ずつ取得します。
- `GET /api/library` と `GET /api/preview` はツリーのSHA、`GET /api/source` はblob SHAを `ETag` にし、`Cache-Control: private, no-cache` で返します。
  ブラウザは毎回再検証し、変わっていなければ本文のない `304` を受け取って手元の応答を使います。
  応答の形を変えたときは `api/library.ts` の `libraryVersion`、`previewVersion`、`sourceVersion` のどれかを上げてください。
- 原稿の先頭のBOM（U+FEFF）は、読み込みから保存の競合検査まで落とさず保ちます。WorkerはUTF-8として読むときにBOMを残し、ブラウザは `Response.text()` ではなく `ignoreBOM` 付きの `TextDecoder` で読みます。保存時の `original` は、読み込んだ本文と1バイトも違わない必要があるためです。BOMを落としていた旧版の応答は、`sourceVersion` を上げて無効にしています。
- ブラウザ: 最後に受け取ったセッションと原稿一覧を `localStorage` に残し、次に開いたときはまずそれを表示してから、サーバーの最新の一覧に置き換えます。一覧は最後に開いたリポジトリとブランチの1件だけで、ログアウトすると消します。原稿の本文は残さず、開くときに毎回サーバーから読みます。
- 保存先の固定: エディターは、開いたときのログイン名・リポジトリ・ブランチを `X-Studio-Workspace` ヘッダーに付けて、読み書きのたびに送ります。Cookieは別のタブと共有されるため、ほかのタブで保存先を切り替えると、古いタブの保存が別のブランチに書き込まれるおそれがあるからです。Workerはヘッダーが現在の選択と違えば、GitHubにアクセスする前に `409` を返します。ローカル版も同じ条件で検査します。ヘッダーは保存先の確認用で、リポジトリへの権限を与えるものではありません。
- 再接続時の保持: ネットワークの復帰などでセッションを再取得したとき、応答が失敗したり、ログイン状態や保存先が変わっていたりしても、開いているエディターは閉じず、未保存の内容を残したまま画面上部に警告と「再試行」を出します。保存先を切り替えるときだけ、新しいセッションに置き換えます。
- 執筆設定のアカウント分離: オンライン版は、設定ページの「執筆時設定」などを `localStorage` に `zenn-studio:<設定名>:<GitHubユーザーID>` のキーで残し、アカウントごとに分けます。ログアウトして別のアカウントでログインしても、前のアカウントの設定は読まず、サーバーへ送りません。サーバーの `/api/settings` も、`X-Studio-User-Id` がログイン中のアカウントと違えば `409` を返します。ローカル版は従来のキーを使います。このキーに切り替える前にブラウザへ残っていた設定は、サーバーへ同期済みなら次のログインで戻り、同期していなかった分は引き継ぎません。
- 保存リクエストの上限: 原稿1件は4MiBまでです。保存は変更前後の本文を送り、JSONでは引用符や改行が2バイトになるため、`PUT /api/source` だけは本文の上限を `16MiB + 4KiB`（`shared/body-limits.ts` の `maxSourceBody`）まで受け付けます。ほかのAPIは8MiBです。4MiBを超える原稿は、本文がこの範囲に収まっていても保存時に `413` で断ります。
- ダッシュボードのカードにポインターを載せる（またはフォーカスする）と、その原稿を先に読み始めます。先読みした内容は20秒以内のクリックで1回だけ使います。
- 読み込み中は、画面上部に細いプログレスバーを出し、一覧はカードの形のスケルトンで表示します。ダッシュボード・原稿・設定の切り替えはView Transition APIでクロスフェードします。動きを減らす設定（`prefers-reduced-motion`）のときと、対応していないブラウザでは切り替えるだけです。

## GitHub App

ログインにはGitHub Appを使います。利用者はインストール時に原稿リポジトリだけを選べるので、Studioが読み書きできるのは、選んだリポジトリに限られます。

### GitHub Appを登録する

[GitHubのDeveloper settings](https://github.com/settings/apps)で、New GitHub Appからアプリを登録します。組織で公開する場合は、組織のSettingsから登録します。

| 項目                                                   | 値                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| GitHub App name                                        | 公開用のアプリ名。同意画面とインストール画面に表示されます |
| Homepage URL                                           | 公開するWorkerのHTTPSオリジン                              |
| Callback URL                                           | 同じオリジンの `/auth/callback` と `/auth/mcp/callback`    |
| Expire user authorization tokens                       | 有効にする                                                 |
| Request user authorization (OAuth) during installation | 無効にする                                                 |
| Setup URL                                              | 同じオリジン（`/` まで）。Redirect on updateを有効にする   |
| Webhook > Active                                       | 無効にする                                                 |
| Repository permissions > Contents                      | Read and write                                             |
| Repository permissions > Pull requests                 | Read and write                                             |
| Repository permissions > Metadata                      | Read-only（Contentsを選ぶと自動で付きます）                |
| その他のRepository・Organization・Account permissions  | 全て No access                                             |
| Where can this GitHub App be installed                 | Any account                                                |

- Contentsは原稿・画像の読み取りと、コミット・ブランチの作成に使います。リモートMCPでは、PRの作成と、`zenn-studio/mcp/` ブランチへの追記にも使います。Pull requestsはリモートMCPがPRを作る・読むために使います。MetadataはリポジトリとBranchの一覧に使います。ほかの権限は要求しません。
- Callback URLは「Add Callback URL」で2件登録します。`/auth/callback` はブラウザのログイン、`/auth/mcp/callback` はMCPクライアントの接続時のログインに使います。
- 「Request user authorization (OAuth) during installation」を有効にすると、インストール直後にstateなしでCallback URLへ戻され、ログインが400で失敗します。無効のままにして、Setup URLからStudioへ戻します。
- 登録後、Client IDを控え、Client secretを生成します。数値のApp IDではなく、`Iv` で始まるClient IDを使います。
- 同意画面のアプリ名、ロゴ、説明は、GitHub Appの設定画面（Display information）で公開用に整えます。
- 利用者は、インストール先のリポジトリをGitHubのSettings → Applications → Installed GitHub Appsからいつでも追加・削除できます。

### 既存のインストールへPull requestsの権限を足す

Pull requestsを追加する前にインストールされたGitHub Appは、利用者が権限の追加を承認するまで、PRの作成と追記が403になります。承認前の権限で動く原稿の読み書きは、そのまま使えます。
このときリモートMCPのツールは、次のエラー文を返します。

```text
GitHub App の Pull requests の権限（Read and write）を承認してください。GitHub の Settings → Applications → Installed GitHub Apps で承認できます
```

利用者は、GitHubのSettings → Applications → Installed GitHub Appsを開き、Studioの権限の追加の依頼を承認します。

### 認証の流れ

1. `/auth/login` がGitHub Appの認可画面へリダイレクトします。stateとPKCEを使い、スコープは指定しません（権限はGitHub Appの設定で決まります）。
2. `/auth/callback` で認可コードをユーザーアクセストークン（`ghu_`）と更新トークンに交換し、暗号化したCookieへ保存します。
3. アクセストークンの有効期間は8時間です。期限の5分前を過ぎたリクエストで更新トークンを使って更新し、新しい更新トークンをCookieへ保存します。更新トークンは一度しか使えません。
4. リポジトリ一覧は `GET /user/installations` と `GET /user/installations/{installation_id}/repositories` で取得します。GitHub Appをインストールしたリポジトリのうち、書き込み可能でアーカイブされていないものだけを出します。直接入力した `owner/repo` も、この一覧にあるときだけ開けます。
5. 一覧が空のとき、または対象を変えたいときは、`https://github.com/apps/<GITHUB_APP_SLUG>/installations/new` へのリンクを画面に出します。

セッションは最長7日で、更新後も延長しません。更新トークンが失効していれば、再ログインが必要になります。
複数のリクエストが同じ更新トークンを使うときは、Durable ObjectがGitHubへの更新を1回にまとめます。更新結果は暗号化して最長10分間保持し、同時に届いたリクエストにも新しいトークンを渡します。
App側で「Expire user authorization tokens」を無効にしていると、更新トークンは発行されず、セッションは最長8時間になります。

ログアウトはブラウザのセッションCookieを削除します。GitHub側の認可を取り消す場合は、GitHubのSettings → Applications → Authorized GitHub Appsからアプリの認可を取り消します。リポジトリへのアクセス自体をやめるときは、Installed GitHub Appsからアンインストールします。
組織のリポジトリは、組織の管理者がGitHub Appのインストールを承認する必要があります。

## Workerの設定

次をWorkerのSecretに設定します。`apps/studio/env.ts` で宣言しているため、デプロイしても設定済みの値は消えません。
ダッシュボード（Settings → Variables and Secrets）か、`cf workers secrets update`（一括は `cf workers secrets bulk-edit`）で設定します。

| 変数                   | 内容                                          |
| ---------------------- | --------------------------------------------- |
| `APP_ORIGIN`           | 公開先のHTTPSオリジン。末尾の `/` は付けない  |
| `GITHUB_CLIENT_ID`     | GitHub AppのClient ID                         |
| `GITHUB_CLIENT_SECRET` | GitHub AppのClient secret                     |
| `GITHUB_APP_SLUG`      | GitHub Appのslug（`github.com/apps/` の後ろ） |
| `SESSION_SECRET`       | 32文字以上のランダムな暗号化鍵                |

`RENDER_URL` や `RENDER_TOKEN` は不要です。リモートMCPのために増やすSecretはありません。

### バインディングと互換フラグ

リモートMCPの認可サーバー（[`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider)）のために、`apps/studio/void.config.ts` に次を宣言しています。

| 項目                                                    | 内容                                                                                                                 |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `middleware/01.worker.ts`                               | OAuthプロバイダーを前に置いたエントリです。Origin・認証・レート制限の検査もここで行います                            |
| `kv_namespaces` の `OAUTH_KV`                           | プロバイダーが登録済みクライアント・認可・トークンを保存するKV namespace                                             |
| `inference.bindings.kv` の `SETTINGS_KV`                | 設定ページの「執筆時設定」、プレビューの配置、AI文章支援の既定モデルを、GitHubのユーザーIDごとに保存するKV namespace |
| `compatibility_flags` の `global_fetch_strictly_public` | CIMD（Client ID Metadata Document）のURLをWorkerから取得するために必要です                                           |

- `OAUTH_KV` は `id` を指定していないため、デプロイが初回にnamespaceを作成します。
  2回目以降は、デプロイ済みのWorkerにある同名のバインディングのnamespaceを引き継ぎます。
  作成にはAPIトークンに「Workers KV Storage」のEdit権限が要るため、「GitHub Actionsからのデプロイ」の `CLOUDFLARE_API_TOKEN` に足してください。
  トークンの権限を増やさない場合は、KV namespaceを手動で作成し、`void.config.ts` の `kv_namespaces` に `id` を書いて固定します。
- `SETTINGS_KV` は、`src/cloud/user-settings.ts` が `void/kv` の `kv.map("settings:v1")` で読み書きします。Voidがデプロイ時にnamespaceを作成し、IDを `void.lock.json` に記録します。記録されたら `void.lock.json` をコミットしてください。キーは `settings:v1:<GitHubのユーザーID>` で、値は小さなJSONです。`OAUTH_KV` とはnamespaceを分けているため、プロバイダーのデータと混ざりません。
  KVは同じキーへの書き込みを1秒に1回に制限するので、クライアントは変更を1.5秒まとめてから送ります。無料枠は書き込みが1日1,000回までです。
- `/api/settings` は、`routes/api/settings.ts` が `defineHandler.withValidator` で本文を検査します。スキーマは `openapi.yaml` から生成した `UpdateUserSettingsBody` です。検査に通らない本文はVoidが400で返します（JSONの本文で、他の `/api/*` のtext/plainとは形が違います）。ログインの確認とGitHubトークンの更新は、`routes/_private.ts` の `forSignedInUser` が行います。このエンドポイントは `src/cloud/api/routes.ts` の表には載せません。表は `worker.fetch` から呼ぶテスト用で、`vi.mock("void/kv")` でKVを差し替える `tests/cloud/user-settings.test.ts` が、ルートのハンドラーを直接呼びます。
- 画面のファイルとAPIは `apps/studio/routes/` が返します。`/api/*` の各エンドポイントは `routes/api/` の1ファイル1エンドポイントで、処理本体は `src/cloud/api/`（`account.ts` / `library.ts` / `write.ts` / `writing.ts`）にあります。ミドルウェアが検査とセッションの読み取りを済ませ、`routes/_private.ts` がGitHubトークンの更新とCookieの再発行を行います。
- `routes/[...path].ts` は、他のルートが返さないパス（画面のパス、静的ファイル）を `src/cloud/worker.ts` の `route` に渡します。`worker.ts` はこの静的ファイルの配信と、テストから呼ぶ `fetch` だけを持つ薄いアダプターです。
- `/` は Void の Islands ページ `pages/index.island.tsx` が返します。セッションが無いリクエストには、ウェルカム画面をサーバーで描画した HTML を返します。island は無く、JavaScript を送りません。`og:url` と `og:image` は `pages/index.server.ts` の `head()` に相対パスで書き、Void がリクエストのオリジンで絶対 URL にします。そのため `prerender = false` にしています。
- セッションがあるリクエストには、同じ `pages/index.server.ts` の loader が `route` を呼び、これまでどおり `index.html`（編集画面）を返します。URL は変えないため、GitHub App の Setup URL と PWA の `start_url` は `/` のままです。
- ウェルカム画面の中身は `src/client/components/welcome.tsx` で、SPA と共有します。Service Worker が保存した画面や `/` 以外の画面の URL では、SPA がこれを描画します。
- 新しいエンドポイントは、`src/cloud/api/` にハンドラーを書き、`routes/api/` にファイルを足し、`src/cloud/api/routes.ts` の表に登録します。表はテストが `worker.fetch` で同じハンドラーを呼ぶために使います。

### Void 構成の注意

- Durable Object のクラス名は Void が `GithubTokenRefreshDurableObject` に決めます。旧 `GithubTokenRefresh` からの入れ替えは、本番で一度だけ手作業で行いました（バインディングを外して旧クラスを削除し、`void deploy --atomic` で新クラスを作成）。
- クラスの作成を含むデプロイは、Void が `--atomic` を求めます。クラスを変えない通常のデプロイは `void deploy` だけで通ります。
- 本番の `OAUTH_KV` は `void.config.ts` の `kv_namespaces` に ID を書いて固定しています。namespace を消すとデプロイが `10041` で失敗するので、消さないでください。
- `middleware/` があるため、静的ファイルを含むすべてのリクエストでWorkerが起動します。OAuth（`/authorize`、`/token`、`/register`、`/.well-known/*`）と `/mcp` が `/api` の外にあり、レート制限もミドルウェアで行うため、`/api` だけをWorker経由にする構成にはできません。移行後は Cloudflare の使用量でリクエスト数とCPU時間を確認してください。
- ローカルの `vp dev` は、ローカルの原稿を扱うStudioの開発サーバーで、`middleware/` は動きません。

### OAuth AppからGitHub Appへの移行

これまでOAuth Appの `GITHUB_CLIENT_ID` と `GITHUB_CLIENT_SECRET` を使っていた環境では、変数名はそのままで、値をGitHub Appのものへ入れ替えます。

1. 上の手順でGitHub Appを登録し、Client IDとClient secretを用意します。
2. `GITHUB_CLIENT_ID` と `GITHUB_CLIENT_SECRET` をGitHub Appの値で更新し、`GITHUB_APP_SLUG` を新しく設定します。
3. デプロイします。既存のセッションはOAuth Appのトークンのままなので、リポジトリ一覧の取得に失敗するか、最長8時間で期限が切れます。利用者にはログアウトして、再ログインしてもらってください。
4. 利用者は、再ログイン後にGitHub Appをインストールし、原稿リポジトリを選びます。
5. 動作を確認したら、旧OAuth Appを削除します。削除すると、旧アプリが発行した `repo` スコープのトークンも全て失効します。

### Cloudflare にログイン（任意）

AI 執筆補助で Workers AI を使うとき、アカウント ID と API トークンを入力する代わりに、Cloudflare の OAuth でログインできます。次の2つの Secret を設定したときだけ、画面に「Cloudflare にログイン」が出ます。未設定ならこれまでどおり手入力です。

| 変数                       | 内容                                         |
| -------------------------- | -------------------------------------------- |
| `CLOUDFLARE_CLIENT_ID`     | Cloudflare の OAuth クライアントの Client ID |
| `CLOUDFLARE_CLIENT_SECRET` | 同じクライアントの Client secret             |

1. Cloudflare ダッシュボードの Manage Account → OAuth clients → Create client、または `cf iam oauth-clients create` で、認可コードフローのクライアントを作ります。Token authentication method は `client_secret_basic`、Redirect URL は `<APP_ORIGIN>/auth/cloudflare/callback` です（GitHub 用の `/auth/callback` とは別です）。作成には「OAuth Clients: Write」権限のトークンが必要で、`cf auth login` のログインでは 403 になります。
2. スコープは `ai.read`、`aig.run`、`account-settings.read` を登録します。`ai.read` が Workers AI の実行、`aig.run` が AI Gateway の Run、`account-settings.read` がログイン後のアカウント ID の取得に必要です。`account-settings.read` がないと、アカウントの一覧が空で返り、ログインに失敗します。スコープの一覧は `GET https://api.cloudflare.com/client/v4/oauth/scopes` で確認できます。
3. Client ID と Client secret を、`cf workers secrets update <名前> --worker zenn-book-studio --text <値>` で Worker の Secret に設定します。

登録するクライアントとリダイレクト URL は、版ごとに別です。認証方式が異なる（オンライン版は `client_secret_basic`、ローカル版は secret なしの PKCE）ため、クライアントは分けます。

| 版         | 認証方式              | リダイレクト URL                                |
| ---------- | --------------------- | ----------------------------------------------- |
| オンライン | `client_secret_basic` | `<APP_ORIGIN>/auth/cloudflare/callback`         |
| ローカル   | `none`（PKCE）        | `http://127.0.0.1:<PORT>/callback`（既定 4310） |

要求するスコープは上の3つが既定です。別のスコープで登録したクライアントを使う場合だけ、スペース区切りの `CLOUDFLARE_OAUTH_SCOPES` で上書きできます。上書きする変数は `env.ts` では宣言していないため、デプロイで消えます。必要なら宣言を追加してください。

- ログインは同じタブで進み、完了すると開いていた画面（`returnTo`。同じオリジンのパスだけ）に戻ります。以後、アカウント ID と API トークンの入力は不要です。未保存の変更があるときは、離れる前にブラウザが確認します。
- アクセストークンは、ログイン中の GitHub アカウントごとに暗号化した Cookie（`__Host-studio-cloudflare-<ユーザー ID>`）へ入れます。ブラウザの JavaScript には返しません。更新トークンは使わず、有効期間は最長1時間です。切れたら、もう一度ログインします。
- 同意画面で選んだアカウントのうち、最初の1件を使います。利用料はそのアカウントに課金されます。
- 手入力した資格情報があれば、そちらを優先します。
- ローカル版は別のクライアント（公開クライアント、PKCE）でログインします。設定は [writing-assist.md](writing-assist.md) の「ローカル版の Cloudflare ログイン」を参照してください。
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
別の環境で動作確認する場合は、その環境専用のGitHub AppとSecretを用意し、`APP_ORIGIN` を確認先の固定オリジンに合わせます。
互換日付は `apps/studio/void.config.ts` で `2026-11-29` を指定しています。この日付では、Mastra の実行に必要な Node.js 互換機能が既定で有効になります。
原稿・画像を配信するすべてのルートをWorkerが認証します。`middleware/` があると Void が `run_worker_first` を `["/**"]` にします。`middleware/` を外さないでください。外すと、静的ファイルとして一致したパスが認証なしで返ります。
利用規約（`/terms`）とプライバシーポリシー（`/privacy`）は、ログイン前にも読めるよう、`apps/studio/public/` の `terms.html`・`privacy.html` を静的アセットとして認証なしで返します。運営者や連絡先を変える場合は、この2つのファイルを編集します。

## リモートMCP

`<APP_ORIGIN>/mcp`（Streamable HTTP）が、MCPクライアントから使えるエンドポイントです。ローカルに何も入れなくても、自分のリポジトリの記事や本をClaude Codeなどのクライアント越しに読み、推敲や続きの執筆をさせられます。
言語モデルを呼ぶのはクライアントで、Workerはsampling（サーバーからクライアントへのモデル呼び出しの依頼）を使いません。ローカル版（stdio）との違いは、認証があること、書き込みがPRまでであること、`fetch_linked_pages` がないことです。ローカル版は [packages/mcp/README.md](https://github.com/UtakataKyosui/zenn-book-studio/blob/main/packages/mcp/README.md) を参照してください。

### 認証

WorkerがOAuth 2.1の認可サーバーで、`/mcp` はその保護されたリソースです。ログインはブラウザ版と同じGitHub Appで行います。

- MCPクライアントにはWorkerが発行したトークンを渡し、GitHubのトークンと更新トークンは渡しません。プロバイダーが暗号化して保存する `props` に入れ、`/mcp` の処理だけが使います。
- クライアントの登録は、Client ID Metadata Document（CIMD）を使えます。対応しないクライアント向けに、Dynamic Client Registration（`/register`）も使えます。認可サーバーとリソースのメタデータは `/.well-known/` 以下で返します。
- スコープは `mcp:read`（原稿と執筆ガイドの読み取り）と `mcp:write`（承認された提案をPRとして書き込む）です。クライアントが指定しなければ両方を付与します。`mcp:write` がない接続では、書き込みのツールがエラーを返します。
- 同意画面で、アプリの名前と公開元・要求するスコープを確認し、GitHubでログインしたあとに、対象のリポジトリと元にするブランチを選びます。リポジトリは、GitHub Appをインストールした書き込み可能なものだけが並びます。選んだリポジトリとブランチは接続に固定され、ツールの入力では変えられません。別のリポジトリを使うときは、接続をやり直します。
- MCPのアクセストークンの寿命は最長1時間です。GitHubのトークンは8時間で切れるため、その期限の5分前に収まるよう、短くなることがあります。更新トークンでアクセストークンを更新するとき、必要ならGitHubのトークンも更新します。
- ログインは、最初の同意から最長7日です。ブラウザ版のセッションと同じで、更新しても延長しません。GitHubのトークンを更新できなくなると、クライアントが再び同意画面を開きます。
- GitHubのSettings → Applications → Authorized GitHub Appsでアプリの認可を取り消すと、MCPの接続でもGitHubへのアクセスが止まります。

### 書き込み範囲

既定ブランチにも、同意画面で選んだブランチにも、直接pushしません。書き込みは、利用者が提案を承認したあとにクライアントが呼ぶ2つのツールだけで、どちらも `zenn-studio/mcp/` から始まるブランチとPRで終わります。利用者はGitHubでPRを確認してマージします。

| ツール                              | 内容                                                                                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_manuscript_pull_request`    | 選んだブランチから `zenn-studio/mcp/<ID>` ブランチを作り、1コミットして、選んだブランチへのPRを作ります                                                               |
| `read_pull_request_manuscript`      | 追記先のPRのheadブランチにある原稿を読みます（読み取り専用）。追記が `stale` を返したときに、head の最新の `revision` を得るために使います                            |
| `append_to_manuscript_pull_request` | 既存のPRのheadブランチにコミットを1つ足します。対象は、接続先のリポジトリの開いているPRのうち、headが `zenn-studio/mcp/` で始まり、baseが選んだブランチのものだけです |

- 競合は、`read_manuscript` が返した `revision` と、書く直前の内容を比べて見つけます。
  作成では選んだブランチ、追記ではPRのheadブランチの内容と比べます。
  食い違うとPRとコミットは作らず、利用者に確認して読み直すよう返します。ブランチの更新は `force: false` で、並行する更新を上書きしません。
- ツールのannotationsは `destructiveHint: false`、`openWorldHint: true` です。
- リポジトリ、ベースのブランチ、GitHubのトークンは接続から決まり、ツールの入力は受け取りません。
- GitHub AppにPull requestsの権限がないインストールでは、PRの作成・追記が403になります。対処は「既存のインストールへPull requestsの権限を足す」を参照してください。

### 公開するツール・Resources・Prompts

ローカル版と同じものを、接続時に選んだブランチの原稿に対して返します。

| 種類      | 名前                                                                                                                                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ツール    | `list_manuscripts`、`read_manuscript`、`start_writing_assist`、`pre_save_check`、`check_review_findings`、`protect_zenn_notation`、`restore_zenn_notation`、`check_suggestion`、`propose_manuscript_update` |
| Resources | `zenn-studio://guides/zenn-markdown`、`zenn-studio://guides/yomiyasu`、`zenn-studio://guides/tsuzuri`、`zenn-studio://style-guide`、`zenn-studio://manuscripts/{+id}`                                       |
| Prompts   | `review_manuscript`、`rewrite_manuscript`、`continue_manuscript`、`pre_save_check`、`independent_review`                                                                                                    |

上の2つのPRのツールも加わります。

`propose_manuscript_update` やPromptsの案内は、ファイルへ書き込む代わりに、承認後にPRのツールを呼ぶよう伝えます。
`fetch_linked_pages` と、`start_writing_assist` の `researchLinks` は、Worker版では出しません。Workerから外部のページを取得するときに非公開アドレスを拒否する仕組みを用意してから、#162で追加します。
Streamable HTTPはセッションを持ちません。リクエストごとにGitHubから原稿を読み、サーバーが開始する通知は送りません（`tools/list` はGitHubを呼びません）。

### MCPのレート制限

`/mcp` へのHTTPリクエストは、1回につき `API_RATE_LIMIT_MCP` を1カウントします。キーはGitHubのユーザーIDで、ブラウザからの `/api/*` とは別の枠です（60リクエスト/60秒）。ホスト型のMCPクライアントはIPアドレスを共有するため、IP単位の制限は使いません。超えると `429` と `Retry-After` を返します。

### 接続する

Claude Codeでは、次のコマンドで登録します。

```sh
claude mcp add --transport http zenn-book-studio <APP_ORIGIN>/mcp
```

登録後にClaude Code内で `/mcp` を実行し、`zenn-book-studio` の認証を選ぶと、ブラウザで同意画面が開きます。

ほかのクライアントでは、リモートMCP（Streamable HTTP）のURLとして `<APP_ORIGIN>/mcp` を登録します。クライアントがOAuth 2.1の認可（CIMDまたはDynamic Client Registration）に対応している必要があります。登録の画面や設定ファイルの書き方は、各クライアントのドキュメントを確認してください。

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

環境変数 `CSP_MODE` でCSPを強制するか、報告だけにするかを切り替えます。`apps/studio/env.ts` で宣言しているため、デプロイしても設定済みの値は消えません。

- 未設定、または `report-only` 以外: `Content-Security-Policy` で強制します（既定）。
- `report-only`: 全体を `Content-Security-Policy-Report-Only` で報告するだけにします。`frame-ancestors 'none'` だけは強制します。

Report-Onlyでは `frame-ancestors` が適用されないため、クリックジャッキングの防止は強制のまま残しています。
新しい機能を追加する前など、ブロックされる可能性を確認したいときは、一時的に `report-only` を設定します。`cf workers secrets update CSP_MODE --worker zenn-book-studio --text report-only` で切り替え、確認後は `--text enforce` で強制へ戻します。

### 違反の見つけ方

ブラウザの開発者ツールのConsoleに、`Refused to ...` または `[Report Only] Refused to ...` と、違反したディレクティブが表示されます。
Web Workerの違反は、開発者ツールで対象のWorkerを選んで確認します。

E2Eは、オンライン版と同じCSPをローカルサーバーに付けて実行します。`apps/studio/e2e/fixtures.ts` がConsoleのCSP違反を集め、1件でもあればテストを失敗にします。
CSPを変えたら `vp run @utakatakyosui/zenn-book-studio#test:e2e` を実行してください。

## エラー監視とレート制限

どちらも `apps/studio/void.config.ts` に宣言してあり、デプロイで有効になります。外部のエラー監視サービスと追加のSecretは不要です。

### エラー監視

`observability.enabled` で[Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)を有効にしています。
Workerの例外と5xx応答は、次の形式のJSONを1行の `console.error` で出力します。

```json
{
  "event": "worker_error",
  "method": "GET",
  "path": "/api/library",
  "status": 502,
  "error": "Error",
  "ray": "..."
}
```

出力するのはメソッド・パス（クエリ文字列なし）・ステータス・エラー名・`CF-Ray` だけです。トークン・Cookie・原稿本文・APIキー・エラーメッセージは含めません。ここに項目を足すときも同じ方針を守ってください。

5xxの確認方法は次のとおりです。

1. Cloudflareダッシュボードの「Workers & Pages」から `zenn-book-studio` の「Observability」を開きます。
2. Query Builderで `$workers.event.response.status` が `>= 500` のイベントを絞り込み、`$workers.event.request.path` でグループ化すると、影響を受けたパスと件数がわかります。
3. 原因を調べるときは `event` が `worker_error` のログを見ます。`ray` は利用者から連絡を受けたときの突き合わせに使えます。

障害時の連絡先として、APIエラーを表示する画面（ログイン直後のエラー、リポジトリ一覧、ワークスペース設定、編集画面の状態表示）に [GitHub Issues](https://github.com/UtakataKyosui/zenn-book-studio/issues) へのリンクを出します。URLは `apps/studio/src/shared/support.ts` です。

### レート制限

`/api/*` に[Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)のbindingで制限をかけます。上限を超えると `429` と `Retry-After`（秒）を返し、画面にはエラー文が出ます。

| binding                          | 数える単位                                                                     | 上限               |
| -------------------------------- | ------------------------------------------------------------------------------ | ------------------ |
| `API_RATE_LIMIT_USER`            | ログイン中のGitHubユーザーID                                                   | 30リクエスト/60秒  |
| `API_RATE_LIMIT_USER_BACKGROUND` | ダッシュボードの起点ブランチ取得と検索用の原稿取得                             | 120リクエスト/60秒 |
| `API_RATE_LIMIT_IP`              | `CF-Connecting-IP`（未ログインの `/api/*` も対象）                             | 120リクエスト/60秒 |
| `API_RATE_LIMIT_OAUTH`           | `/token`・`/register` への POST と `/authorize` への GET の `CF-Connecting-IP` | 30リクエスト/60秒  |
| `API_RATE_LIMIT_MCP`             | `/mcp` のログイン中のGitHubユーザーID                                          | 60リクエスト/60秒  |
| `API_RATE_LIMIT_MCP_IP`          | Bearerトークン付きの `/mcp` の `CF-Connecting-IP`                              | 300リクエスト/60秒 |

値は `apps/studio/src/cloud/rate-limit.ts` の `apiRateLimits` が唯一の定義で、`void.config.ts` もこれを読みます。`namespace`（`134001` から `134006`）はCloudflareアカウント内で一意にする必要があります。他のWorkerと重複する場合は変更してください。

- 上限の根拠: GitHub APIは1ユーザーあたり1時間5,000回です。`/api` の1リクエストはGitHubを3〜5回呼びます（リポジトリのスナップショットだけで3回）。1分30回なら、最大の頻度を1時間近く続けない限り上限に届きません。通常の編集は1分10回を下回ります。GitHubの上限へ近づく前に止めます。短時間の連打で起きるGitHub側の二次制限も避けられます。
- `/token` と `/register` への POST、`/authorize` への GET は `API_RATE_LIMIT_OAUTH` で、IPアドレスごとに数えます。`/authorize` はクライアントがClient ID Metadata Documentを使うと、Workerが `client_id` のURLを外部へ取りに行くためです。
- Bearerトークン付きの `/mcp` は、プロバイダーがトークンをKVで引く前に `API_RATE_LIMIT_MCP_IP` でIPごとに数えます。無効なトークンを送り続ける要求がKVを読み続けるのを止めるためです。ホスト型のMCPクライアントはIPを共有するので、上限はユーザー単位より大きくしています。トークンなしの要求はKVを読まずに401になるため数えません。
- `/mcp` のリクエストは `API_RATE_LIMIT_MCP` で数えます。詳細は「リモートMCP」を参照してください。
- ダッシュボードの起点ブランチ取得と類似検索は、編集操作とは別の枠で数えます。IP単位でもこの2種類の読み取りに専用のキーを使います。
- bindingの上限は、1つのCloudflareロケーション内でキーごとに数えます。複数のロケーションをまたぐ総量は保証しないため、厳密な利用量の管理ではなく、短時間の過剰な要求を止めるためのものです。期間は10秒か60秒しか選べません。
- bindingが未設定の環境（ローカル開発、テスト）では制限しません。bindingの呼び出しに失敗したときも要求は止めず、`rate_limit_unavailable` をログに出します。
- 制限に達した要求は `rate_limited` をログ（`console.warn`）に出し、`scope`（`user`、`ip`、`mcp`、`oauth`、`mcpIp`）で枠を区別できます。
- 上限を変えるときは `apiRateLimits` の値を変更してデプロイします。ダッシュボードの「Workers & Pages」から `zenn-book-studio` の「Settings」「Bindings」で、設定した値を確認できます。

429の確認は、デプロイ後にログインしたブラウザの開発者ツールで、`/api/session` へ1分間に30回を超えて要求します。上限を超えた要求に `429` と `Retry-After: 60` が返り、1分ほどで戻ります。

## ビルドと配信

Node.js 22.18以上とVite+を用意し、リポジトリルートから実行します。

```sh
vp install
vp run @utakatakyosui/zenn-book-studio#build:worker
```

このタスクは `apps/studio` で `vp build` を実行します。Voidのプラグインが、Worker本体を `apps/studio/dist/ssr`、静的ファイルを `apps/studio/dist/client` に書きます。
`dist/ssr/index.js` がWorker本体、`dist/ssr/wrangler.json` がデプロイ設定です。`dist/server` はnpmパッケージ用なのでデプロイしないでください。
デプロイは、リポジトリのルートで `pnpm run deploy`（`apps/studio` の `deploy:cloudflare`、中身は `void deploy --platform cloudflare`）を実行します。初回は、既存のWorker `zenn-book-studio` を `void deploy` の対話リンクで引き継ぎ、できた `apps/studio/void.lock.json` をコミットします。
設定は `apps/studio/void.config.ts`、ビルドの設定は `apps/studio/vite.config.ts` と `apps/studio/scripts/cloudflare-worker.ts` です。
[Static Assets](https://developers.cloudflare.com/workers/static-assets/)の `not_found_handling` は Void の既定の `none` です。画面のパスは `routes/[...path].ts` を通って `worker.ts` が `index.html` に読み替えて返します。
静的ファイルもアプリが `ASSETS` から返すため、Voidが持つハッシュ付きファイル向けのキャッシュ設定は適用されません。
`worker.ts` の `pinnedAssetCache` が、内容が変わるとURLも変わるファイル（`/assets/` 直下のビルド出力と、版をディレクトリ名に含むフォント）だけに `Cache-Control: public, max-age=31536000, immutable` を付けます。
`sw.js`、`manifest.webmanifest`、`public/` 直下のファイルは毎回再検証します。
`public/assets/` にファイルを置くときは、版を含むディレクトリに入れて `pinnedAssetDirectories` に追加してください。
`routing.headers` は404にも適用されるため、古いチャンクへの404が1年間キャッシュされないよう、ここには使いません。

npmパッケージ用の画面は `vp build --mode package` で `dist/client` に出力します。それ以外の `vp build`はCloudflare用のビルドです。開発サーバーとテストでは、Voidのプラグインを使いません。
`pages/` も Cloudflare 用のビルドだけが読み込みます。このビルドでは `@void/react` の `voidReact()` が React のプラグインを含むため、`vite.config.ts` の `react()` は外しています。Islands のプラグインはクライアントのビルドの入力を書き換えるため、`scripts/cloudflare-worker.ts` で `index.html` を入力に足しています。

執筆補助のMastra Agentを含め、Workerは1つの `index.js`（約6.4MB、gzipで約1.7MB）にまとめます。移行時の基準はgzipで3MiB以内です。`void deploy` の出力にあるアップロードサイズで確認できます。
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

`worker` ジョブが `vp build` でWorkerをビルドします。`main` へのpushでCIが全て成功すると、`void-deploy.yml` が `workflow_run` で動き、CIが確認した同じコミットを `void deploy --platform cloudflare` でProductionへデプロイします。CIが失敗したコミットはデプロイしません。ドキュメントだけの変更でも、CIが成功すれば再デプロイします。`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` をリポジトリのSecretに、`CLOUDFLARE_WORKERS_SUBDOMAIN` をリポジトリのVariableに設定してください。手動で動かすときは、Actionsの「Deploy to Cloudflare」から `workflow_dispatch` で実行します。デプロイは `void-deploy.yml` だけが行い、`ci.yml` にはデプロイのジョブを置きません。
プルリクエストやマージキューではデプロイしません。

GitHubのリポジトリに次を設定します。`deploy` ジョブは `production` Environmentで実行されるため、シークレットはそのEnvironmentに登録します。

| 名前                           | 種類     | 内容                                                                                               |
| ------------------------------ | -------- | -------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`         | Secret   | 権限が「Account / Workers Scripts / Edit」だけのAPIトークン                                        |
| `CLOUDFLARE_ACCOUNT_ID`        | Secret   | CloudflareのアカウントID                                                                           |
| `CLOUDFLARE_WORKERS_SUBDOMAIN` | Variable | アカウントのworkers.devサブドメイン。`void deploy` が新しいVersionの準備完了を確認するのに使います |

デプロイで `403 Forbidden` が出た場合は、[Cloudflare APIトークン](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)の対象アカウントを確認します。
`CLOUDFLARE_ACCOUNT_ID` のアカウントを対象に含め、そのアカウントに対してWorkers ScriptsのEdit権限を付与します。
`401 Unauthorized`（`[10000] Authentication error`）は、トークン自体が拒否された状態です。トークンの期限切れ・失効・再生成、または別のトークンの貼り付けが原因です。Cloudflareの「My Profile → API Tokens」でトークンの状態と有効期限（End date）を確認し、必要なら新しく発行して `production` Environmentの `CLOUDFLARE_API_TOKEN` を更新します。
`production` Environmentのシークレットは、リポジトリのシークレットより優先されます。両方に同じ名前がある場合は、`production` 側を更新してください。
GitHubの `production` Environmentに設定した値を修正したら、最新の `main` を対象にデプロイを実行します。
CI成果物の保持期間は1日です。期限切れの場合は最新の `main` のコードをビルドし、上記の手順でデプロイします。

Worker名は `void.config.ts` の `cloudflare.name`（`zenn-book-studio`）です。初回のデプロイで作成されます。上の「Workerの設定」の変数・Secretは、初回デプロイ後に設定してください。

## 動作確認

1. 未ログインで `/api/library`、`/api/book-snapshot`、`/images`、`/manuscripts` が401を返すことを確認します。3で原稿を作成した後は実際の画像URLでも確認します。
2. GitHubでログインし、テスト用の原稿リポジトリとブランチを開きます。READMEなどがコミット済みのブランチが必要です。
3. 本と章を作り、GitHubで章と目次が同じコミットにあることを確認します。
4. Markdownを保存し、別の画面で同じ原稿を書き換えた場合は古い内容で上書きできないことを確認します。
5. Zenn記法プレビューと、日本語・画像・複数章を含むPDFの生成・ダウンロードを確認します。
6. ログアウト後、1と同じURLに加え、実際の `/images/…` と `/manuscripts/…` のURLへキャッシュを無効にしてアクセスし、401を確認します。
7. GitHub Appのインストール時に原稿リポジトリだけを選び、一覧にそのリポジトリだけが出ること、選ばなかったリポジトリを `owner/repo` で直接入力しても開けないことを確認します。
8. GitHubのInstalled GitHub Appsで、権限がContentsとPull requestsのRead and write、MetadataのRead-onlyだけであることを確認します。
9. アクセストークンの期限（8時間）が過ぎた後も、再ログインなしで保存できることを確認します。
10. `curl -I <APP_ORIGIN>/` で、`Content-Security-Policy`（`frame-ancestors 'none'` を含む）、`Strict-Transport-Security`、`Permissions-Policy` が付くことを確認します。
11. 未ログインで `curl -i <APP_ORIGIN>/mcp` が401を返し、`<APP_ORIGIN>/.well-known/oauth-authorization-server` がJSONを返すことを確認します。
12. MCPクライアントで `<APP_ORIGIN>/mcp` を登録し、ブラウザの同意画面でアプリ名・スコープを確認します。GitHubでログインしたあと、原稿リポジトリとテスト用のブランチを選んで許可します。
13. 接続後、ツール一覧に `create_manuscript_pull_request` と `append_to_manuscript_pull_request` が含まれ、`fetch_linked_pages` が含まれないことを確認します。`list_manuscripts` と `read_manuscript` で、選んだブランチの原稿が読めることを確認します。
14. クライアントに推敲を頼み、提案を承認します。PRが `zenn-studio/mcp/<ID>` ブランチから選んだブランチへ作られ、既定ブランチと選んだブランチに直接のコミットがないことを確認します。PRにコミットが1つだけあることも確認します。
15. 続けて追記を頼み、同じPRにコミットが1つ増えることを確認します。別の画面で同じ原稿を書き換えてから、古い `revision` を渡して書くと、PRとコミットは作られず、読み直しを促す結果が返ることを確認します。
16. Pull requestsの権限を承認する前のインストールでは、PRの作成が403になり、権限の承認を促すエラー文が返ることを確認します。

公開URLが変わる場合は、同じWorkerのHTTPSオリジンをGitHub AppのHomepage URL・Setup URLと `APP_ORIGIN` に設定し、Callback URLをそのオリジンの `/auth/callback` と `/auth/mcp/callback` に更新します。切り替え先ですべての動作確認が通った後に、旧Pagesプロジェクトを削除します。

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

GitHubログイン後、GitHub Appをインストールしたリポジトリのうち、書き込み可能なものを更新順に一覧表示します。
Zennの記事管理用のリポジトリを名前で絞り込み、選択して「開く」を押してください。
一覧にない場合は「さらに読み込む」を押すか、一覧の上のリンクからGitHub Appのインストール先に原稿リポジトリを追加します。`owner/repo` の直接入力も使えますが、インストール先に含まれないリポジトリは開けません。
編集開始後は左サイドバー下の「設定」から保存先の確認・切り替え・ログアウトを行えます。
