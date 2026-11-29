import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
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
      <div className="flex flex-wrap items-center gap-3 border-b bg-background px-4 py-2 text-sm">
        <span>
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
        <main className="mx-auto grid max-w-xl gap-4 p-8">
          <h1 className="text-xl font-semibold">GitHubの原稿を編集する</h1>
          <p>
            GitHubでログインし、書き込み権限のある原稿リポジトリを開きます。保存すると選んだブランチにコミットします。
          </p>
          <p className="text-sm text-muted-foreground">
            非公開リポジトリを編集するため、GitHubのrepo権限を要求します。認可画面で対象アプリと権限を確認してください。
          </p>
          <Button asChild>
            <a href="/auth/login">GitHubでログイン</a>
          </Button>
        </main>
      ) : !user.repo || choosing ? (
        <form
          className="mx-auto grid max-w-xl gap-4 p-8"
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
          <h1 className="text-xl font-semibold">原稿リポジトリを開く</h1>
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
