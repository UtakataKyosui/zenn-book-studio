import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { WritingAssist } from "@/components/writing-assist";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { lintManuscript, type ManuscriptIssue } from "@/lib/manuscript-lint";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import {
  aiCheckOnSave,
  saveCheckOnSave,
  setAiCheckOnSave,
  setSaveCheckOnSave,
} from "@/lib/writing-settings";
import { describeAutoFix, type AutoFixed } from "@/lib/auto-fix";
import type { RepositoryLint } from "../../shared/repository-lint";

interface Props {
  source: string;
  enabled: RepositoryLint;
  online: boolean;
  /** The save button's label, e.g. "保存" or "保存して表示". */
  action: string;
  /** What was fixed automatically just before this check, or null when nothing was. */
  autoFixed: AutoFixed | null;
  onClose: () => void;
  /** `finding` marks one review fix, after which the check stays open for the next one. */
  onApply: (
    task: "rewrite" | "continue",
    suggestion: string,
    options?: { finding: boolean },
  ) => void;
  onSave: () => Promise<void>;
}

export function SaveCheck({
  source,
  enabled,
  online,
  action,
  autoFixed,
  onClose,
  onApply,
  onSave,
}: Props) {
  const [issues, setIssues] = useState<ManuscriptIssue[] | null>(null);
  const [error, setError] = useState("");
  const [skipLint, setSkipLint] = useState(false);
  const [ai, setAi] = useState(aiCheckOnSave);
  const [always, setAlways] = useState(aiCheckOnSave);
  const [hide, setHide] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  // Chosen when the dialog opens, so hiding the check from here only applies from the next save.
  const [showLint] = useState(saveCheckOnSave);
  const available = showLint && (enabled.markdownlint || enabled.textlint);
  const ready = !available || issues !== null || skipLint;

  useEffect(() => {
    const controller = new AbortController();
    setIssues(null);
    setError("");
    setSkipLint(false);
    if (!available) return;
    lintManuscript(source, enabled, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setIssues(result.issues);
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : "Lint に失敗しました。");
      },
    );
    return () => controller.abort();
  }, [source, enabled.markdownlint, enabled.textlint]);

  const remember = (
    <Label className="flex items-center gap-2 font-normal">
      <input
        type="checkbox"
        checked={always}
        onChange={(event) => {
          setAlways(event.target.checked);
          setAiCheckOnSave(event.target.checked);
        }}
      />
      保存のたびに AI 校正を開く
    </Label>
  );

  const hideNext = (
    <Label className="flex items-center gap-2 font-normal">
      <input
        type="checkbox"
        checked={hide}
        onChange={(event) => {
          setHide(event.target.checked);
          setSaveCheckOnSave(!event.target.checked);
        }}
      />
      次から Lint のチェックを表示しない（設定ページでもとに戻せます）
    </Label>
  );

  const lint = showLint ? (
    <section aria-label="保存前のLint" className="grid gap-2 rounded-md border p-3 text-sm">
      {autoFixed && (
        <p role="status" data-testid="auto-fixed">
          自動修正: {describeAutoFix(autoFixed)}
          。直した内容は、この画面を閉じたあと「元に戻す」で戻せます。
        </p>
      )}
      <p role="status">
        {!available
          ? "このリポジトリには Lint（表記ルールの自動チェック）が導入されていないため、省略します。"
          : error ||
            (issues === null
              ? "Lint（表記ルールの自動チェック）を実行中…"
              : issues.length
                ? `Lint: ${issues.length} 件の指摘があります。確認してから保存できます。`
                : "Lint: 指摘はありません。")}
      </p>
      {error && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={skipLint}
            onChange={(event) => setSkipLint(event.target.checked)}
          />
          今回の Lint を省略する
        </label>
      )}
      {issues && issues.length > 0 && (
        <ol className="grid max-h-48 gap-2 overflow-y-auto" aria-label="保存前のLint指摘">
          {issues.map((issue, index) => (
            <li key={index}>
              {issue.engine} / {issue.rule} / {issue.line} 行 {issue.column} 列: {issue.message}
            </li>
          ))}
        </ol>
      )}
    </section>
  ) : null;

  if (ai)
    return (
      <WritingAssist
        body={splitManuscript(source).body}
        online={online}
        onClose={onClose}
        onApply={onApply}
        saveCheck={{
          ready,
          action,
          onSave,
          content: (
            <>
              {lint}
              {remember}
            </>
          ),
        }}
      />
    );

  async function save() {
    if (!ready || saving) return;
    setSaving(true);
    setMessage("");
    try {
      await onSave();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>保存前チェック</DialogTitle>
          <DialogDescription>
            指摘があっても保存できます。自動修正を設定している場合を除き、原稿は自動では書き換えません。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {lint}
          {message && (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          )}
          {remember}
          {showLint && hideNext}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" disabled={saving} onClick={() => setAi(true)}>
            <Sparkles />
            AI で校正してから保存
          </Button>
          <Button disabled={!ready || saving} onClick={save}>
            {saving ? "保存中…" : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
