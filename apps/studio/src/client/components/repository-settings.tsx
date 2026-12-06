import { Alert } from "@/components/ui/alert";
import { SupportContact } from "@/components/support-contact";
import { useState } from "react";
import { RepositoryPicker } from "@/components/repository-picker";
import { BranchPicker } from "@/components/branch-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { branchPrefixes, newBranchRule, validNewBranch } from "../../shared/repository-branches";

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
  const [creating, setCreating] = useState(false);
  const [prefix, setPrefix] = useState<string>(branchPrefixes[0].prefix);
  const [rest, setRest] = useState("");
  const newBranch = prefix + rest.trim();
  const newBranchInvalid = creating && rest.trim() !== "" && !validNewBranch(newBranch);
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
        if (creating && !validNewBranch(newBranch)) {
          setError(newBranchRule);
          return;
        }
        setBusy(true);
        setError("");
        try {
          await (creating
            ? api.selectRepository(selectedRepo, newBranch, { base: selectedBranch })
            : api.selectRepository(selectedRepo, selectedBranch));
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
        label={creating ? "作成元のブランチ" : "使用するリモートブランチ"}
      />
      <fieldset className="grid gap-3 rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">ブランチ</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="ブランチの開き方">
          {[
            { value: false, label: "既存のブランチを開く" },
            { value: true, label: "作成元から新しいブランチを作って開く" },
          ].map(({ value, label }) => (
            <Label
              key={String(value)}
              className="flex items-center gap-2 rounded-md border p-2.5 font-normal has-[:checked]:border-primary has-[:checked]:bg-accent"
            >
              <input
                type="radio"
                name="branch-mode"
                checked={creating === value}
                disabled={busy}
                onChange={() => setCreating(value)}
              />
              {label}
            </Label>
          ))}
        </div>
        {creating && (
          <>
            <div className="flex min-w-0 flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <Label htmlFor="new-branch-prefix">種類</Label>
                <select
                  id="new-branch-prefix"
                  className="native-select"
                  value={prefix}
                  disabled={busy}
                  onChange={(event) => setPrefix(event.target.value)}
                >
                  {branchPrefixes.map(({ prefix, label }) => (
                    <option key={prefix} value={prefix}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid min-w-0 flex-1 basis-full gap-1 sm:basis-auto">
                <Label htmlFor="new-branch-name">名前</Label>
                <div className="flex min-w-0 items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
                  <span
                    className="shrink-0 pl-2.5 font-mono text-sm text-muted-foreground"
                    aria-hidden="true"
                  >
                    {prefix}
                  </span>
                  <input
                    id="new-branch-name"
                    className="h-9 min-w-0 flex-1 bg-transparent pr-2.5 font-mono text-sm outline-none"
                    value={rest}
                    disabled={busy}
                    placeholder="my-first-post"
                    spellCheck={false}
                    autoComplete="off"
                    aria-describedby="new-branch-help"
                    aria-invalid={newBranchInvalid || undefined}
                    onChange={(event) => setRest(event.target.value)}
                  />
                </div>
              </div>
            </div>
            <p
              id="new-branch-help"
              className={
                newBranchInvalid ? "text-sm text-destructive" : "text-sm text-muted-foreground"
              }
            >
              {newBranchInvalid
                ? "使えない文字が含まれています。英数字・ハイフン・ドット・スラッシュなどで名前を付けてください（空白・~ ^ : ? * [ \\ や .. は使えません）。"
                : rest.trim()
                  ? `「${newBranch}」を GitHub に作成してから開きます。`
                  : "例: article/my-first-post、book/typescript-guide/chapter-2。スラッシュで区切って階層にできます。"}
            </p>
          </>
        )}
      </fieldset>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {local
          ? "選んだリポジトリ・ブランチはPC内の専用フォルダーに取得します。ブランチを指定した場合は専用の作業コピーを使い、既存の編集は上書きしません。保存はローカルのファイルへの書き込みです。GitHubへの反映には別途コミット・pushが必要です。"
          : "既存のブランチを選ぶか、article/・book/ で始まる新しいブランチを作ってください。「保存」でGitHubにコミットされます。Zenn連携ブランチでは公開設定に応じてZennへの公開も実行されます。"}
      </p>
      {error && (
        <Alert variant="destructive">
          {error}
          <SupportContact className="block" />
        </Alert>
      )}
      <Button disabled={busy || (creating && !validNewBranch(newBranch))} type="submit">
        {busy ? "確認中…" : creating ? "ブランチを作成して開く" : "開く"}
      </Button>
    </form>
  );
}
