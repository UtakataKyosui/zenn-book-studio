import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BookOpen, LogIn, Layers3, PenLine } from "lucide-react";
import { StudioMark } from "@/components/studio-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Studio } from "@/studio";

interface OnlineSession {
  online: true;
  login: string | null;
  repo: string | null;
  branch: string | null;
}

async function getSession(): Promise<OnlineSession | null> {
  const response = await fetch("/api/session");
  // The local CLI does not implement the online session API.
  if (response.status === 404) return null;
  if (!response.ok) throw Error(await response.text());
  return response.json();
}

export function OnlineStudio() {
  const session = useQuery({ queryKey: ["session"], queryFn: getSession, retry: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  if (session.isPending) return <p className="p-6">読み込み中…</p>;
  if (session.error)
    return (
      <p role="alert" className="p-6">
        {session.error.message}
      </p>
    );
  if (!session.data) return <Studio />;
  const user = session.data;
  return (
    <>
      <div className="session-bar flex flex-wrap items-center gap-3 border-b px-5 py-3 text-sm">
        <StudioMark />
        <span className="min-w-0 break-words">
          {user.login
            ? `${user.login} · ${user.repo ?? "原稿リポジトリ未選択"}${user.branch ? " / " + user.branch : ""}`
            : "オンライン原稿スタジオ"}
        </span>
        {user.repo && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (
                window.confirm("未保存の変更がある場合は失われます。リポジトリを切り替えますか？")
              )
                setChoosing(true);
            }}
          >
            リポジトリを切り替える
          </Button>
        )}
        {user.login && (
          <form
            method="post"
            action="/auth/logout"
            className="ml-auto"
            onSubmit={(event) => {
              if (!window.confirm("未保存の変更がある場合は失われます。ログアウトしますか？"))
                event.preventDefault();
            }}
          >
            <Button size="sm" variant="ghost" type="submit">
              ログアウト
            </Button>
          </form>
        )}
      </div>
      {!user.login ? (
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
            <Button asChild size="lg" className="w-full">
              <a href="/auth/login">
                <LogIn />
                GitHubでログイン
              </a>
            </Button>
            <p className="text-sm leading-relaxed text-muted-foreground">
              非公開リポジトリの編集にrepo権限を使用します。認可画面で対象アプリと権限を確認してください。
            </p>
          </section>
        </main>
      ) : !user.repo || choosing ? (
        <form
          className="repository-card mx-auto grid w-full max-w-xl gap-5 p-8"
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError("");
            try {
              const response = await fetch("/api/repository", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ repo: data.get("repo"), branch: data.get("branch") }),
              });
              if (!response.ok) throw Error(await response.text());
              window.location.assign("/");
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div>
            <p className="eyebrow mb-3">WORKSPACE</p>
            <h1 className="text-2xl font-semibold">原稿リポジトリを開く</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              執筆する場所と、変更の保存先を選びます。
            </p>
          </div>
          <Label htmlFor="repo">GitHubリポジトリ（owner/repo）</Label>
          <Input
            id="repo"
            name="repo"
            placeholder="owner/manuscripts"
            defaultValue={user.repo ?? ""}
            required
            disabled={busy}
          />
          <Label htmlFor="branch">保存先ブランチ（空欄ならデフォルトブランチ）</Label>
          <Input id="branch" name="branch" defaultValue={user.branch ?? ""} disabled={busy} />
          <p className="text-sm text-muted-foreground">
            READMEなどを含む既存のブランチを指定してください。「保存」でGitHubにコミットされます。Zenn連携ブランチでは公開設定に応じてZennへの公開も実行されます。
          </p>
          {error && <p role="alert">{error}</p>}
          <Button disabled={busy} type="submit">
            {busy ? "確認中…" : "開く"}
          </Button>
          {choosing && (
            <Button variant="ghost" type="button" onClick={() => setChoosing(false)}>
              キャンセル
            </Button>
          )}
        </form>
      ) : (
        <Studio key={user.repo + ":" + user.branch} />
      )}
    </>
  );
}
