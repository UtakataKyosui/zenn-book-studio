import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { diffSegments, mergeSegments } from "@/lib/line-diff";

/**
 * A rewrite shown as changes against the body. Each change is taken or left on its own, and
 * only the taken ones are applied. Mount it with `key={suggestion}`: a new suggestion starts
 * with every change taken.
 */
export function SuggestionReview({
  body,
  suggestion,
  onApply,
}: {
  body: string;
  suggestion: string;
  onApply: (text: string) => void;
}) {
  const segments = useMemo(() => diffSegments(body, suggestion), [body, suggestion]);
  const changes = segments.flatMap((segment, index) =>
    segment.kind === "change" ? [{ segment, index }] : [],
  );
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const accepted = changes.map((_, change) => !left.has(change));
  const taken = accepted.filter(Boolean).length;
  const added = changes.reduce((total, { segment }) => total + segment.added.length, 0);
  const removed = changes.reduce((total, { segment }) => total + segment.removed.length, 0);

  const choose = (change: number, take: boolean) =>
    setLeft((current) => {
      const next = new Set(current);
      if (take) next.delete(change);
      else next.add(change);
      return next;
    });
  const chooseAll = (take: boolean) =>
    setLeft(take ? new Set() : new Set(changes.map((_, change) => change)));

  const contextBefore = (index: number) => {
    const previous = segments[index - 1];
    return previous?.kind === "same" ? previous.lines.at(-1) : undefined;
  };
  const contextAfter = (index: number) => {
    const next = segments[index + 1];
    return next?.kind === "same" ? next.lines[0] : undefined;
  };

  return (
    <div className="grid gap-2">
      <details open className="rounded-md border text-sm">
        <summary className="cursor-pointer list-none rounded-md px-3 py-2 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
          変更点を確認（<span className="text-emerald-800">+{added} 行</span> /{" "}
          <span className="text-red-800">−{removed} 行</span>）
        </summary>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
          <p role="status" className="text-muted-foreground">
            {changes.length} 件の変更のうち {taken} 件を取り込みます
          </p>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={taken === changes.length}
              onClick={() => chooseAll(true)}
            >
              すべて取り込む
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={taken === 0}
              onClick={() => chooseAll(false)}
            >
              すべて取り込まない
            </Button>
          </div>
        </div>
        <ol aria-label="提案による変更点" className="max-h-72 overflow-y-auto border-t">
          {changes.map(({ segment, index }, change) => {
            const take = accepted[change];
            const before = contextBefore(index);
            const after = contextAfter(index);
            return (
              <li key={index} className="border-b last:border-b-0">
                <div className="flex items-center justify-between gap-2 bg-muted/40 px-3 py-1.5">
                  <span className="text-xs font-medium">
                    変更 {change + 1} / {changes.length}
                  </span>
                  <div role="group" aria-label={`変更 ${change + 1} の扱い`} className="flex gap-1">
                    <Button
                      size="sm"
                      variant={take ? "default" : "outline"}
                      aria-pressed={take}
                      onClick={() => choose(change, true)}
                    >
                      取り込む
                    </Button>
                    <Button
                      size="sm"
                      variant={take ? "outline" : "default"}
                      aria-pressed={!take}
                      onClick={() => choose(change, false)}
                    >
                      取り込まない
                    </Button>
                  </div>
                </div>
                <div className="font-mono text-xs">
                  {before !== undefined && (
                    <p className="px-3 py-0.5 whitespace-pre-wrap text-muted-foreground">
                      <span aria-hidden="true">{"  "}</span>
                      {before || " "}
                    </p>
                  )}
                  {segment.removed.map((text, line) => (
                    <p
                      key={"r" + line}
                      className={
                        "bg-red-50 px-3 py-0.5 whitespace-pre-wrap text-red-900" +
                        (take ? " line-through decoration-red-300" : "")
                      }
                    >
                      <span aria-hidden="true">− </span>
                      <span className="sr-only">削除: </span>
                      {text || " "}
                    </p>
                  ))}
                  {segment.added.map((text, line) => (
                    <p
                      key={"a" + line}
                      className={
                        "bg-emerald-50 px-3 py-0.5 whitespace-pre-wrap text-emerald-900" +
                        (take ? "" : " line-through decoration-emerald-300 opacity-60")
                      }
                    >
                      <span aria-hidden="true">+ </span>
                      <span className="sr-only">追加: </span>
                      {text || " "}
                    </p>
                  ))}
                  {after !== undefined && (
                    <p className="px-3 py-0.5 whitespace-pre-wrap text-muted-foreground">
                      <span aria-hidden="true">{"  "}</span>
                      {after || " "}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </details>
      <Button
        variant="outline"
        disabled={taken === 0}
        onClick={() => onApply(mergeSegments(segments, accepted))}
      >
        {taken === changes.length
          ? "提案で本文を置き換える"
          : `選んだ ${taken} 件の変更だけを本文に反映`}
      </Button>
    </div>
  );
}
