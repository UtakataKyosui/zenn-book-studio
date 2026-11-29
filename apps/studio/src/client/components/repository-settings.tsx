import { Alert } from "@/components/ui/alert";
import { useState } from "react";
import { RepositoryPicker } from "@/components/repository-picker";
import { BranchPicker } from "@/components/branch-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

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
  const [selectedBranch, setSelectedBranch] = useState(local ? "" : (branch ?? ""));
  function changeRepository(value: string) {
    setSelectedRepo(value);
    setSelectedBranch("");
  }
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
          const branch = data.get("branch");
          await api.selectRepository(selectedRepo, typeof branch === "string" ? branch : "");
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
        onChange={changeRepository}
        disabled={busy}
        local={local}
      />
      <Label htmlFor="repo">リポジトリ名（一覧から選択、または直接入力）</Label>
      <Input
        id="repo"
        name="repo"
        value={selectedRepo}
        onChange={(event) => changeRepository(event.target.value)}
        placeholder="owner/manuscripts"
        required
        disabled={busy}
      />
      <BranchPicker
        repo={selectedRepo}
        value={selectedBranch}
        onChange={setSelectedBranch}
        disabled={busy}
      />
      <p className="text-sm leading-relaxed text-muted-foreground">
        {local
          ? "選んだリポジトリ・ブランチはPC内の専用フォルダーに取得します。ブランチを指定した場合は専用の作業コピーを使い、既存の編集は上書きしません。保存はローカルのファイルへの書き込みです。GitHubへの反映には別途コミット・pushが必要です。"
          : "READMEなどを含む既存のブランチを指定してください。「保存」でGitHubにコミットされます。Zenn連携ブランチでは公開設定に応じてZennへの公開も実行されます。"}
      </p>
      {error && <Alert variant="destructive">{error}</Alert>}
      <Button disabled={busy} type="submit">
        {busy ? "確認中…" : "開く"}
      </Button>
    </form>
  );
}
