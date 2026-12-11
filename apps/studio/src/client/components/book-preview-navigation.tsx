import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { BookPreview } from "@/lib/api";
import { isTocDepth, type TocDepth } from "@/lib/toc-depth";

export const tocDepthOptions: { value: TocDepth; label: string }[] = [
  { value: 0, label: "非表示 (0)" },
  { value: 1, label: "h1まで (1)" },
  { value: 2, label: "h2まで (2)" },
  { value: 3, label: "h3まで (3)" },
];

export function BookPreviewNavigation({
  book,
  chapter,
  depth,
  busy,
  onChapter,
  onDepth,
}: {
  book: BookPreview;
  chapter: number;
  depth: number;
  busy?: boolean;
  onChapter: (index: number) => void;
  onDepth: (depth: TocDepth) => void;
}) {
  const chapterId = useId();
  const depthId = useId();
  return (
    // The grid track must be allowed to shrink below the select's intrinsic width,
    // otherwise the whole nav grows wider than its container and scrolls sideways.
    <nav aria-label="本の目次" className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <p className="font-semibold">{book.title}</p>
      {book.summary && (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{book.summary}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={chapterId}>目次</Label>
        <select
          id={chapterId}
          className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1"
          value={chapter}
          disabled={busy}
          onChange={(event) => onChapter(Number(event.target.value))}
        >
          {book.chapters.map((chapter, index) => (
            <option key={chapter.id} value={index}>
              {index + 1}. {chapter.title}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          disabled={busy || chapter <= 0}
          onClick={() => onChapter(chapter - 1)}
        >
          前の章
        </Button>
        <Button
          variant="outline"
          disabled={busy || chapter >= book.chapters.length - 1}
          onClick={() => onChapter(chapter + 1)}
        >
          次の章
        </Button>
        <Label htmlFor={depthId}>章内目次</Label>
        <select
          id={depthId}
          className="rounded-md border bg-background px-2 py-1"
          value={depth}
          disabled={busy}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (isTocDepth(next)) onDepth(next);
          }}
        >
          {tocDepthOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </nav>
  );
}
