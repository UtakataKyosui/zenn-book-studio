import { BookOpen, LogIn, Layers3, PenLine } from "lucide-react";
import { WelcomeAbout, WelcomeFooter } from "@/components/welcome-about";
import { WelcomePermissions } from "@/components/welcome-permissions";
import { buttonVariants } from "@/components/ui/button";

/**
 * ログイン前の画面。オンライン版の `/` はサーバーがこれを描画し（`pages/index.island.tsx`）、
 * Service Worker が保存した画面や `/` 以外の URL では SPA が描画する。
 * 操作はリンクだけにして、JavaScript なしで動くようにする。
 */
export function Welcome() {
  return (
    <main className="welcome-shell">
      <section className="welcome-intro">
        <p className="eyebrow">ZENN BOOK STUDIO</p>
        <h1>
          知識を組み立て、
          <br />
          一冊にする。
        </h1>
        <p className="welcome-description">
          アイデアを原稿へ。原稿を、読者の手元へ。
          <br />
          Zennと紙の本を、ひとつの執筆空間で。
        </p>
        <div className="blueprint" aria-hidden="true">
          <svg viewBox="0 0 520 280" fill="none">
            <circle cx="270" cy="140" r="112" stroke="currentColor" strokeDasharray="3 7" />
            <path d="M52 210H470M110 36V254M415 28V252" stroke="currentColor" opacity=".35" />
            <path d="m155 89 112-38 111 64-112 39z" fill="#d9e7ff" stroke="#5279b6" />
            <path d="m155 89 111 65v111l-111-65z" fill="#f5f9ff" stroke="#5279b6" />
            <path d="m266 154 112-39v111l-112 39z" fill="#2457d6" stroke="#5279b6" />
            <path d="m173 119 74 43m-74-23 74 43m-74-23 48 28" stroke="#8ca7cd" />
            <path d="m286 174 71-25m-71 45 71-25m-71 45 46-16" stroke="#bdd3ff" />
            <path d="m173 66 112-38 111 64" stroke="#2457d6" />
            <circle cx="110" cy="210" r="5" fill="#2457d6" />
            <circle cx="415" cy="89" r="5" fill="#2457d6" />
          </svg>
          <span className="blueprint-caption">構想 / 執筆 / 組版</span>
        </div>
      </section>
      <section className="welcome-card" aria-labelledby="login-heading">
        <span className="feature-icon">
          <PenLine size={24} />
        </span>
        <p className="eyebrow">YOUR WRITING SPACE</p>
        <h2 id="login-heading">ここから、書きはじめよう。</h2>
        <p className="text-muted-foreground leading-relaxed">
          GitHubの原稿リポジトリを開いて、執筆をはじめましょう。保存した変更は、選んだブランチにコミットされます。
        </p>
        <div className="welcome-features">
          <div>
            <BookOpen />
            <span>
              ひとつの原稿、ふたつの届け方<small>Zennの表示と、本のPDFを確認</small>
            </span>
          </div>
          <div>
            <Layers3 />
            <span>
              原稿の履歴はGitHubに<small>記事と章をまとめて管理</small>
            </span>
          </div>
        </div>
        <a
          data-slot="button"
          href="/auth/login"
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          <LogIn />
          GitHubでログイン
        </a>
        <p className="text-sm leading-relaxed text-muted-foreground">
          インストール時に選んだ原稿リポジトリだけを対象にします。要求する権限はContents（読み書き）とMetadata（読み取り）のみで、原稿の読み書きに使います。
        </p>
      </section>
      <WelcomeAbout />
      <WelcomePermissions />
      <WelcomeFooter />
    </main>
  );
}
