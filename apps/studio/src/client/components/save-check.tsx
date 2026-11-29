import { useEffect, useState } from "react";
import { WritingAssist } from "@/components/writing-assist";
import { lintManuscript, type ManuscriptIssue } from "@/lib/manuscript-lint";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import type { RepositoryLint } from "../../shared/repository-lint";

interface Props {
  source: string;
  enabled: RepositoryLint;
  online: boolean;
  onClose: () => void;
  onApply: (task: "rewrite" | "continue", suggestion: string) => void;
  onSave: () => Promise<void>;
}

export function SaveCheck({ source, enabled, online, onClose, onApply, onSave }: Props) {
  const [issues, setIssues] = useState<ManuscriptIssue[] | null>(null);
  const [error, setError] = useState("");
  const [skipLint, setSkipLint] = useState(false);
  const available = enabled.markdownlint || enabled.textlint;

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
          setError(error instanceof Error ? error.message : "Lintに失敗しました。");
      },
    );
    return () => controller.abort();
  }, [source, enabled.markdownlint, enabled.textlint]);

  return (
    <WritingAssist
      body={splitManuscript(source).body}
      online={online}
      onClose={onClose}
      onApply={onApply}
      saveCheck={{
        ready: !available || issues !== null || skipLint,
        onSave,
        content: (
          <section aria-label="保存前のLint" className="grid gap-2 rounded-md border p-3 text-sm">
            <p role="status">
              {!available
                ? "Lintは連携先で未導入のため省略します。"
                : error || (issues === null ? "Lintを実行中…" : `Lint: ${issues.length} 件の指摘`)}
            </p>
            {error && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={skipLint}
                  onChange={(event) => setSkipLint(event.target.checked)}
                />
                今回のLintを省略する
              </label>
            )}
            {issues && issues.length > 0 && (
              <ol className="grid max-h-48 gap-2 overflow-y-auto" aria-label="保存前のLint指摘">
                {issues.map((issue, index) => (
                  <li key={index}>
                    {issue.engine} / {issue.rule} / {issue.line} 行 {issue.column} 列:{" "}
                    {issue.message}
                  </li>
                ))}
              </ol>
            )}
          </section>
        ),
      }}
    />
  );
}
