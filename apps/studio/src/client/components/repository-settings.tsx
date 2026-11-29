import { useState } from "react";
import { RepositoryPicker } from "@/components/repository-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function RepositorySettings({
  local,
  repo,
  branch,
  confirmSwitch = false,
  onSelected,
}: {
  local: boolean;
  repo: string | null;
  branch: string | null;
  confirmSwitch?: boolean;
  onSelected: () => Promise<void>;
}) {
  const [selectedRepo, setSelectedRepo] = useState(local ? "" : (repo ?? ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          confirmSwitch &&
          !window.confirm("未保存の変更がある場合は失われます。リポジトリを切り替えますか？")
        )
          return;
        const data = new FormData(event.currentTarget);
        setBusy(true);
        setError("");
        try {
          const response = await fetch("/api/repository", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ repo: selectedRepo, branch: data.get("branch") ?? "" }),
          });
          if (!response.ok) throw Error(await response.text());
          await onSelected();
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
          setBusy(false);
        }
      }}
    >
      <RepositoryPicker
        value={selectedRepo}
        onChange={setSelectedRepo}
        disabled={busy}
        local={local}
      />
      <Label htmlFor="repo">リポジトリ名（一覧から選択、または直接入力）</Label>
      <Input
        id="repo"
        name="repo"
        value={selectedRepo}
        onChange={(event) => setSelectedRepo(event.target.value)}
        placeholder="owner/manuscripts"
        required
        disabled={busy}
      />
      {!local && (
        <>
          <Label htmlFor="branch">保存先ブランチ（空欄ならデフォルトブランチ）</Label>
          <Input id="branch" name="branch" defaultValue={branch ?? ""} disabled={busy} />
        </>
      )}
      <p className="text-sm leading-relaxed text-muted-foreground">
        {local
          ? "選んだリポジトリはPC内の専用フォルダーに取得します。既存の作業コピーは更新せず再利用します。保存はローカルのファイルへの書き込みです。GitHubへの反映には別途コミット・pushが必要です。"
          : "READMEなどを含む既存のブランチを指定してください。「保存」でGitHubにコミットされます。Zenn連携ブランチでは公開設定に応じてZennへの公開も実行されます。"}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button disabled={busy} type="submit">
        {busy ? "確認中…" : "開く"}
      </Button>
    </form>
  );
}
