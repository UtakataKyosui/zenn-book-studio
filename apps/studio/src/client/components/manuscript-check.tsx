import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { lintManuscript, type ManuscriptIssue } from "@/lib/manuscript-lint";
import type { RepositoryLint } from "../../shared/repository-lint";

interface Props {
  source: string;
  enabled: RepositoryLint;
  onClose: () => void;
  onLocate: (issue: ManuscriptIssue) => void;
  onAI: () => void;
}

export function ManuscriptCheck({ source, enabled, onClose, onLocate, onAI }: Props) {
  const [issues, setIssues] = useState<ManuscriptIssue[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    const controller = new AbortController();
    setIssues(null);
    setError("");
    lintManuscript(source, enabled, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setIssues(result.issues);
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : "原稿チェックに失敗しました。");
      },
    );
    return () => controller.abort();
  }, [source, attempt, enabled.markdownlint, enabled.textlint]);

  const visible = issues?.filter((issue) => filter === "all" || issue.engine === filter);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>原稿チェック</DialogTitle>
          <DialogDescription>
            未保存の変更を含む原稿を、連携先リポジトリで導入されている
            {[enabled.markdownlint && "MarkdownLint", enabled.textlint && "Textlint"]
              .filter(Boolean)
              .join("・")}
            で検査します。検査ルールはアプリの共通設定を使います。原稿はブラウザ内で処理されます。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="manuscript-check-filter">表示する指摘</label>
          <select
            id="manuscript-check-filter"
            className="rounded-md border bg-background px-2 py-1"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="all">すべて</option>
            {enabled.markdownlint && <option value="MarkdownLint">MarkdownLint</option>}
            {enabled.textlint && <option value="Textlint">Textlint（AI 表現を含む）</option>}
          </select>
          <Button variant="outline" onClick={onAI}>
            yomiyasu・tsuzuri で AI 校正
          </Button>
        </div>
        <p role="status" className="text-sm">
          {error ||
            (issues === null
              ? "原稿をチェック中…（初回は校正用ファイルを読み込みます）"
              : issues.length
                ? `${issues.length} 件の指摘があります。行番号を押すと Markdown の該当箇所を開きます。`
                : "指摘はありません。")}
        </p>
        {error && (
          <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            再試行
          </Button>
        )}
        {visible && visible.length === 0 && issues && issues.length > 0 && (
          <p>選択した種類の指摘はありません。</p>
        )}
        <ol className="grid gap-3" aria-label="原稿の指摘">
          {visible?.map((issue, index) => (
            <li
              key={`${issue.engine}-${issue.rule}-${issue.line}-${issue.column}-${index}`}
              className="rounded-md border p-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="link" onClick={() => onLocate(issue)}>
                  {issue.line} 行 {issue.column} 列
                </Button>
                <span>{issue.engine}</span>
                <code className="break-all text-xs text-muted-foreground">{issue.rule}</code>
              </div>
              <p className="mt-2 break-words">{issue.message}</p>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
