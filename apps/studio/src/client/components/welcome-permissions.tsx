/** ログイン前に、GitHub へ求める権限とトークンの保存方法を説明する。 */
export function WelcomePermissions() {
  return (
    <section className="welcome-section" aria-labelledby="permissions-heading">
      <p className="eyebrow">PERMISSIONS</p>
      <h2 id="permissions-heading">GitHubの権限と、トークンの扱い</h2>
      <div className="welcome-permissions">
        <div>
          <h3>求める権限と使い道</h3>
          <p>
            GitHubの認可画面で <code>repo</code>
            権限を求めます。非公開リポジトリを含め、あなたがアクセスできるリポジトリへの読み書きにあたる広い権限です。
          </p>
          <p>
            使うのは、原稿リポジトリの選択、原稿と画像の読み込み、保存時のコミット、ブランチの作成だけです。操作するのは、あなたが選んだ原稿リポジトリです。
          </p>
        </div>
        <div>
          <h3>トークンの保存方法</h3>
          <p>
            アクセストークンは、暗号化したCookieとしてあなたのブラウザにだけ置きます。運営者のサーバーには保存せず、ブラウザのJavaScriptにも渡しません。
          </p>
          <p>
            有効期間は最長8時間で、ログアウトすると削除されます。GitHubの認可は、GitHubのSettingsのApplicationsからいつでも取り消せます。AIのAPIキーは、「このブラウザに保存」を選んだときだけ90日間保存します。
          </p>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        詳しくは<a href="/privacy">プライバシーポリシー</a>をご覧ください。
      </p>
    </section>
  );
}
