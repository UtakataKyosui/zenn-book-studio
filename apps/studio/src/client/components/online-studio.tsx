import { Alert } from "@/components/ui/alert";
import { RepositorySettings } from "@/components/repository-settings";
import { SupportContact } from "@/components/support-contact";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BookOpen, LogIn, Layers3, PenLine } from "lucide-react";
import { StudioMark } from "@/components/studio-mark";
import { WelcomeAbout, WelcomeFooter } from "@/components/welcome-about";
import { WelcomePermissions } from "@/components/welcome-permissions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { PreviewLayout } from "@/components/live-zenn-preview";
import { Studio } from "@/studio";
import { api } from "@/lib/api";
import { navigate, useRoute } from "@/lib/route";

const previewLayoutKey = "zenn-studio.preview-layout";
/** Marks a settings entry the app pushed, so closing it can go back to the screen behind. */
const settingsState = { studio: "settings" };

export function OnlineStudio() {
  const session = useQuery({ queryKey: ["session"], queryFn: api.session, retry: false });
  const settingsOpen = useRoute().page === "settings";
  const setSettingsOpen = (open: boolean) => {
    if (open) navigate({ page: "settings" }, { state: settingsState });
    else if (history.state?.studio === settingsState.studio) history.back();
    else navigate({ page: "dashboard" }, { replace: true });
  };
  const [resetting, setResetting] = useState(false);
  const [previewLayout, setPreviewLayout] = useState<PreviewLayout>(() => {
    try {
      return localStorage.getItem(previewLayoutKey) === "side" ? "side" : "modal";
    } catch {
      return "modal";
    }
  });
  const queryClient = useQueryClient();
  async function onRepositorySelected() {
    // Unmount the old editor and its unload guard before loading the new workspace.
    setResetting(true);
    // The open manuscript belongs to the previous repository.
    navigate({ page: "dashboard" }, { replace: true });
    try {
      await queryClient.cancelQueries({ queryKey: ["library"] });
      queryClient.removeQueries({ queryKey: ["library"] });
      queryClient.removeQueries({ queryKey: ["origin-branch"] });
      await session.refetch();
    } finally {
      setResetting(false);
    }
  }
  if (resetting)
    return (
      <p role="status" className="p-6">
        リポジトリを切り替え中…
      </p>
    );
  if (session.isPending) return <p className="p-6">読み込み中…</p>;
  if (session.error)
    return (
      <Alert variant="destructive" className="m-6 w-auto">
        {session.error.message}
        <SupportContact className="block" />
      </Alert>
    );
  const user = session.data;
  const settings = (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>ワークスペース設定</DialogTitle>
          <DialogDescription>プレビューの表示方法や原稿の保存先を設定します。</DialogDescription>
        </DialogHeader>
        <div className="hidden gap-2 border-b pb-4 lg:grid">
          <Label htmlFor="preview-layout">PCでのプレビュー</Label>
          <select
            id="preview-layout"
            className="native-select w-full"
            value={previewLayout}
            onChange={(event) => {
              const next = event.currentTarget.value === "side" ? "side" : "modal";
              setPreviewLayout(next);
              try {
                localStorage.setItem(previewLayoutKey, next);
              } catch {
                // The selected layout still works for the current session.
              }
            }}
          >
            <option value="modal">モーダルで表示</option>
            <option value="side">執筆欄の右横に常時表示</option>
          </select>
        </div>
        {user?.repo && (
          <>
            <div className="grid gap-2 border-b pb-4 text-sm">
              <p>{user.local ? "ローカル編集" : `GitHub: ${user.login}`}</p>
              <p className="break-all font-mono">
                {user.repo}
                {user.branch ? " / " + user.branch : ""}
              </p>
            </div>
            <RepositorySettings
              local={!!user.local}
              repo={user.repo}
              branch={user.branch}
              confirmSwitch
              onSelected={onRepositorySelected}
            />
            {!user.local && (
              <form
                method="post"
                action="/auth/logout"
                onSubmit={(event) => {
                  if (!window.confirm("未保存の変更がある場合は失われます。ログアウトしますか？"))
                    event.preventDefault();
                }}
              >
                <Button type="submit" variant="ghost">
                  ログアウト
                </Button>
              </form>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
  if (!user)
    return (
      <>
        <Studio previewLayout={previewLayout} onOpenSettings={() => setSettingsOpen(true)} />
        {settings}
      </>
    );
  return (
    <>
      {!user.repo && (
        <div className="session-bar flex items-center gap-3 border-b px-5 py-3 text-sm">
          <StudioMark />
          <span>オンライン原稿スタジオ</span>
        </div>
      )}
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
      ) : !user.repo ? (
        <main className="repository-card mx-auto grid w-full max-w-xl gap-5 p-8">
          <div>
            <p className="eyebrow mb-3">WORKSPACE</p>
            <h1 className="text-2xl font-semibold">原稿リポジトリを開く</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              Zennの記事を管理するリポジトリを選んで、執筆をはじめましょう。
            </p>
          </div>
          <RepositorySettings
            local={!!user.local}
            repo={user.repo}
            branch={user.branch}
            onSelected={onRepositorySelected}
          />
        </main>
      ) : (
        <>
          <Studio
            key={user.repo + ":" + user.branch}
            previewLayout={previewLayout}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          {settings}
        </>
      )}
    </>
  );
}
