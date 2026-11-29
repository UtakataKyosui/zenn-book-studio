# Zenn Book Studio

Zennの記事と本をWYSIWYGで編集し、同じMarkdownからZenn画面と技術書典向けのA5 / B5本文PDFを確認するローカルCMSです。CLIで編集画面を起動します。

## 起動

Node.js 22.18以上を使います。

```sh
npx @utakatakyosui/zenn-book-studio /path/to/manuscripts
```

表示される `http://127.0.0.1:4310` を開きます。左の一覧から原稿を選んで編集し「保存」を押すと、元のファイルに反映されます。
「本を作成」で書名とIDを指定し、「章を追加」で本文を書き始められます。章は本の `config.yaml` の `chapters` に自動登録されます。章順の変更はこの配列を編集してください。「ファイルを作成」で直接Markdownを追加した場合は、手動で章順へ登録します。

「Zennで確認」は公式CLIの画面を表示します。「技術書典向けPDF」は同じ章を目次順に組版し、扉・目次・本文・奥付を生成します。未保存の変更があれば保存前に確認し、生成したPDFをダウンロードできます。
PDFは本文のローカル画像を読み込みます。原稿のHTMLは出力しません。外部画像は代替テキスト、Web埋め込みはサービス名とURL、メッセージ・折りたたみは通常の本文になります。表紙、背幅、塗り足し、印刷所ごとの入稿仕様は別途調整してください。
ポートは環境変数 `PORT` と `ZENN_PORT`（既定4311）で変更できます。信頼する原稿を手元で扱うシングルユーザー向けの構成です。

## AI 執筆補助

Markdown の編集画面で「AI 執筆補助」を開くと、校正・改善点の確認、本文の推敲、続きの執筆を依頼できます。推敲や続きの提案は確認・編集してから本文に反映でき、保存は通常どおり「保存」ボタンで行います。依頼に含めるのは、未保存の編集を含む現在の本文と追加の要望です。YAML ヘッダーは送信しません。

ローカル版とオンライン版で、Claude と OpenAI のモデルを提供元ごとに選択できます。Claude は [Claude Console](https://platform.claude.com/)、GPT は [OpenAI Platform](https://platform.openai.com/api-keys) で発行した API キーを入力し、「提案を生成」を押します。Studio のサーバーが Mastra のモデルルーターを使って選択した提供元に直接リクエストします。API 利用料は各提供元でサブスクと別に計算されます。

オンライン版の「このブラウザに保存」は、提供元ごとのキーを GitHub アカウントに紐づけた暗号化 Cookie に90日間保存します。次回はキー欄を空にして生成できます。同じ画面で更新・削除でき、ブラウザのサイトデータを消去しても削除されます。保存機能の追加前からログインしている場合は、GitHub に再ログインしてください。

「本文の推敲」で「独立レビュー付きで比較する」を選ぶと、同じモデルを2回呼び出します。1回目は通常の推敲、2回目は原文と推敲案を比較して技術的な意味の変化や根拠のない追記を修正するレビューです。処理中は（リンク先を参照する場合はその取得、）通常案の生成、独立レビュー、記法の確認の進捗を表示します。通常案とレビュー後の案を切り替えて編集し、選んだ案を反映できます。各呼び出しの所要時間と、提供元が報告したトークン数を表示します。

「思考深度」で、モデルが回答前に考える量を「浅い」「標準」「深い」から選べます。Claude には adaptive thinking と effort、OpenAI には reasoning effort として渡します。「モデルの既定」ではどちらも送らず、各モデルの既定値で動きます。深くするほど時間と出力トークン（料金）が増えます。対応していない値を OpenAI のモデルが受け取った場合、その指定は無視されます。

モデルへの指示には、Zenn 独自の記法（メッセージ、折りたたみ、ファイル名付きコード、リンクカードや埋め込み、画像の幅指定、数式、脚注など）の説明を含めます。「本文の推敲」では送信前の前処理として、これらのブロックを `zenn-preserved` の目印に置き換えます。モデルが目印を残した位置へ、元の記法を一字も変えずに戻します。目印が欠けた・重複した提案や、目印を展開して記法を書き換えた提案は、反映できないエラーになります。

「本文中のリンク先（最大5件）を取得して参照する」を選ぶと、Studio のサーバーが本文のリンク・リンクカード・URL だけの行から公開ページを取得します。ページのタイトルと本文の抜粋（各3,000文字まで）を参照データとしてモデルに渡し、校正ではリンク先との食い違いを指摘させます。取得するのは http / https の URL だけで、IP アドレスや `localhost`・`.local` などのホスト名、そこへのリダイレクトは取得しません。ローカル版では、名前解決後のアドレスがプライベート IP かどうかは確認していません。コードブロック内の URL は対象外です。1件5秒・512KB までで、HTML とテキスト以外のページや取得に失敗したページは「確認できなかった」としてモデルに伝えます。抜粋はモデルの提供元へ送信されます。

- Claude — Sonnet 5.5（初期選択）、Opus 5.5、Haiku 5.5、Fable 5.2、Sonnet 4.6
- OpenAI — GPT-6.2 Sol、GPT-6.2 Astra、GPT-6.1 Terra、GPT-6 Luna、GPT-5.4 mini

AI 執筆補助の品質は [Mastra の evals](https://mastra.ai/docs/evals/vitest-integration) で検証します。`tests/server/evals/` で生成処理を Mastra のワークフローとして登録し、提案が返ること、Zenn 記法が一字も変わらずに残ること、YAML ヘッダーがないこと、指定した事実（バージョンやコマンド）が残ることを採点します。通常の `vp run test` では台本どおりに答えるモデルを使うため、API キーなしで評価の配線と検査を確認できます（`vp run` は環境変数を渡さないため、実モデルの評価はスキップされます。`WRITING_EVAL_API_KEY` を設定したシェルで `vp test` を直接実行すると、実モデルの評価も走ります）。実モデルでの評価は `WRITING_EVAL_API_KEY=<キー> vp run test:evals` で実行します（モデルは `WRITING_EVAL_MODEL`、既定は `anthropic/claude-haiku-5-5`）。API 利用料がかかります。GitHub Actions では「Writing evals」ワークフローを手動実行します。リポジトリのシークレット `ANTHROPIC_EVAL_API_KEY` または `OPENAI_EVAL_API_KEY` が必要です。登録手順は [docs/writing-evals.md](https://github.com/UtakataKyosui/zenn-book-studio/blob/main/docs/writing-evals.md) を参照してください。

## Dashboardの検索

「本」「記事」のタブで原稿一覧を切り替えます。入力中はタイトル・ファイル名で絞り込み、Enterまたは「意味検索」で選択中の一覧を意味の近い順に並べます。記事は本文、本は設定と章の本文も対象です。関連度順の上位20件を表示するため、関連の薄い原稿が含まれる場合があります。

意味検索には日本語対応の `multilingual-e5-small` をブラウザ内のWeb Workerで使用します。初回利用時だけでなく、ブラウザのキャッシュが消えた場合もHugging FaceとjsDelivrからモデル・実行用ファイルをダウンロードします。原稿と検索語を外部AIへ送信せず、APIキーやAPI料金は不要です。モデルの版はコード内で固定しています。

処理中は進捗を表示し、キャンセルできます。原稿量や端末によって時間がかかり、検索ごとに選択中の原稿を読み直して計算します。原稿・検索ベクトルは永続保存せず、検索完了またはキャンセル時にWorkerを終了します。読み込み失敗時も通常の検索を使えます。

実モデルの検証は `SEMANTIC_MODEL_SMOKE=1 vp exec playwright test e2e/semantic.spec.ts` で実行できます（先にビルドが必要です）。通常のE2Eではネットワークとモデルに依存する1件をスキップし、画面の検索・失敗・キャンセルをWorkerの応答で検証します。

## 同じ原稿でZennと紙の本を書く

Markdownファイルを選ぶとVditorのWYSIWYGエディタが開き、見出し・太字・箇条書き・コード・リンク・表を編集できます。「Markdown」でソース編集に切り替えられます。タイトル・公開設定のYAMLヘッダーは本文から分離し、未編集のヘッダーはそのまま保持します。config.yamlなどの設定ファイルはソースとして編集します。

Zennのメッセージ・折りたたみ・埋め込み・ファイル名付きコード、HTMLや数式のブロックは `zenn-preserved` コードブロックに置き換えてWYSIWYG変換から保護します。元の記法は保存時に復元します。保護ブロックを編集・削除する場合はMarkdownモードを使ってください。保護ブロックが壊れた場合は保存を止めるので、エディタの「元に戻す」で復元してください。通常の本文はWYSIWYG編集時にMarkdownの空白や装飾記法が整形される場合があります。未編集での保存やモード切り替えだけでは原稿を書き換えません。

エディタのスクリプト・CSS・日本語UIはインストールしたパッケージからローカル配信します。原稿画像は `/images/example.png` または章からの相対パスを指定できます（画面表示はPNG / JPEG / GIF / WebP）。

「紙の本の設定」を開くと、Zennの公開設定とは別の `books/<本のID>/print.yaml` を編集できます。

```yaml
size: A5 # A5 または B5。ファイルがなければB5
title: "" # 空欄ならZennの書名を使う
# fontDir: fonts # 任意。books/<本のID>/fonts のフォントも使う
author: 著者名
edition: 2026年11月29日 初版発行
colophon: |
  発行: サークル名
  連絡先: https://example.com
```

本文や設定を編集して「保存」し、ZennとPDFをそれぞれ確認してください。Zenn向けの原稿自体は変換せず、PDF生成時だけ紙面用に変換します。

## GitHubの原稿リポジトリを開く

Gitをインストールした環境で、原稿を管理しているリポジトリを指定できます。

```sh
npx @utakatakyosui/zenn-book-studio --repo owner/manuscripts ./manuscripts
# SSH認証を使う場合
npx @utakatakyosui/zenn-book-studio --repo git@github.com:owner/manuscripts.git ./manuscripts
```

取得先を省略すると、カレントディレクトリの下のリポジトリ名のフォルダーを使います。
未取得ならcloneし、既存フォルダーならGitのルートとoriginが指定先に一致することを確認して開きます。
privateリポジトリはGitのcredential helperまたはSSH agentで事前に認証してください。URLへのトークン埋め込みには対応しません。
編集内容はその作業コピーに保存されます。再起動時のpull、commit、pushは行いません。
更新の取得やGitHubへの反映は、変更を確認してから通常のGit操作で実施してください。

## ライブラリとして使う

原稿の読み書きとPDF生成は [`@utakatakyosui/zenn-book-core`](https://www.npmjs.com/package/@utakatakyosui/zenn-book-core)、WYSIWYG編集でZenn記法を保護する変換は [`@utakatakyosui/zenn-manuscript`](https://www.npmjs.com/package/@utakatakyosui/zenn-manuscript) として別に配布しています。別のCMSに組み込む場合はこれらを利用してください。

[Zenn公式エディターのパッケージ](https://github.com/zenn-dev/zenn-editor)と[Typst](https://typst.app/)を利用しています。

## PDFの組版とライセンス

PDFは [Typst](https://typst.app/) で組版します。TypstとNode.jsから呼び出す [`@myriaddreamin/typst-ts-node-compiler`](https://github.com/Myriad-Dreamin/typst.ts) は、どちらも [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) で提供されています。商用で販売する本の組版にも使えます。

日本語フォントは、インストール済みのフォントからSource Han Serif JP、Noto Serif CJK JP、Hiragino Mincho ProNの順に探します。見つからない場合はPDFを生成せず、エラーを表示します。
フォントをインストールできない環境では、OTFまたはTTFのフォントファイルを原稿ディレクトリ内に置き、`print.yaml` の `fontDir` に本のディレクトリからの相対パスを指定します。

Source Han SerifとNoto Serif CJKは [SIL Open Font License](https://openfontlicense.org/) で提供されており、販売する本のPDFにも埋め込めます。Hiragino Mincho ProNはmacOSに付属するフォントです。販売する本に使う場合は、macOSの使用許諾を確認してください。

### 画面からGitHubのリポジトリを選ぶ

ローカル版でも左サイドバー下の「設定」から、GitHub上の原稿リポジトリを選べます。
一覧の取得と新しい作業コピーの取得にはGitHub CLI（`gh`）が必要です。
事前にターミナルで `gh auth login` を実行してください。認証情報はブラウザへ送信しません。

一覧は書き込み可能なリポジトリを更新順に表示し、名前の絞り込み・追加読み込み・直接入力に対応します。
選んだリポジトリは `~/.cache/zenn-book-studio/repositories/owner/repo` に取得します。
既存の作業コピーはpullやresetをせず再利用し、未コミットの原稿を維持します。
切り替え後の「保存」はその作業コピーへの書き込みです。GitHubへ反映するには、別途commit・pushしてください。
オンライン版はGitHubログイン後に初回のリポジトリを選択し、以降は「設定」から切り替えます。
