import { ClipboardCheck, GitBranch, Printer, Search, Smartphone, Sparkles } from "lucide-react";

const repository = "https://github.com/UtakataKyosui/zenn-book-studio";

const features = [
  {
    icon: Sparkles,
    title: "AI執筆補助・校正",
    body: "校正、推敲、続きの執筆を依頼できます。ClaudeやOpenAIは自分のAPIキー、またはCloudflare Workers AIで使い、提案は確認・編集してから反映します。",
  },
  {
    icon: ClipboardCheck,
    title: "原稿チェック",
    body: "原稿リポジトリに導入したTextlintとMarkdownLintで、保存前の原稿をブラウザ内で検査します。",
  },
  {
    icon: Search,
    title: "意味検索",
    body: "原稿一覧を意味の近い順に並べます。原稿と検索語はブラウザの外へ送りません。",
  },
  {
    icon: Printer,
    title: "Zennの表示と本のPDF",
    body: "同じMarkdownから、Zennの表示と、技術書典向けのA5・B5本文PDFを確認できます。",
  },
  {
    icon: GitBranch,
    title: "GitHubに保存",
    body: "記事と本の章を、選んだブランチへコミットします。履歴はGitHubに残ります。",
  },
  {
    icon: Smartphone,
    title: "PWA",
    body: "アプリとしてインストールでき、画面のファイルを保存して次回の読み込みを速めます。",
  },
];

/** 実装済みの機能と画面の紹介。 */
export function WelcomeAbout() {
  return (
    <section className="welcome-section" aria-labelledby="features-heading">
      <p className="eyebrow">FEATURES</p>
      <h2 id="features-heading">できること</h2>
      <p className="text-muted-foreground leading-relaxed">
        Zenn の記事と本をブラウザで書き、プレビューし、GitHub に保存する執筆スタジオ
      </p>
      <ul className="welcome-feature-list">
        {features.map(({ icon: Icon, title, body }) => (
          <li key={title}>
            <Icon aria-hidden="true" />
            <div>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="welcome-screenshots">
        <figure>
          <img
            src="/screenshots/dashboard.png"
            alt="原稿一覧の画面。本と記事の切り替え、公開状態やトピックでの絞り込み、意味検索の入力欄が並ぶ"
            width="1440"
            height="900"
            loading="lazy"
          />
          <figcaption>原稿一覧と意味検索</figcaption>
        </figure>
        <figure>
          <img
            src="/screenshots/book-editor.png"
            alt="本の章の編集画面。WYSIWYGとMarkdownの切り替え、AI執筆補助、原稿チェック、Zennで確認、技術書典向けPDFのボタンが並ぶ"
            width="1440"
            height="1000"
            loading="lazy"
          />
          <figcaption>編集画面とAI執筆補助</figcaption>
        </figure>
      </div>
    </section>
  );
}

/** 利用規約、プライバシーポリシー、ソースコード、ローカル版への導線。 */
export function WelcomeFooter() {
  return (
    <footer className="welcome-footer">
      <nav aria-label="フッター">
        <a href="/terms">利用規約</a>
        <a href="/privacy">プライバシーポリシー</a>
        <a href={repository} target="_blank" rel="noreferrer">
          GitHubリポジトリ
        </a>
        <a href={repository + "/issues"} target="_blank" rel="noreferrer">
          不具合の報告・要望（Issue）
        </a>
        <a
          href={repository + "/blob/main/apps/studio/README.md#起動"}
          target="_blank"
          rel="noreferrer"
        >
          ローカル版の導入方法（npm）
        </a>
      </nav>
      <p>
        ローカル版は <code>npx @utakatakyosui/zenn-book-studio &lt;原稿ディレクトリ&gt;</code>{" "}
        で起動します。
      </p>
    </footer>
  );
}
