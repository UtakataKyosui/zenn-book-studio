import { memo, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { bookOf } from "@/lib/api";
import { useWorkspaceApi } from "@/lib/workspace-api";
import { bookTocDepth, type TocDepth } from "@/lib/toc-depth";
import { loadPreviewModule } from "@/lib/preview-module";
import { BookPreviewNavigation } from "@/components/book-preview-navigation";

export const zennPreviewSandbox =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";

export type PreviewLayout = "modal" | "side";

export const LiveZennPreview = memo(function LiveZennPreview({
  id,
  source,
  sourceError,
  online,
  zennUrl,
}: {
  id: string;
  source: string | undefined;
  sourceError: string | undefined;
  online: boolean;
  zennUrl: string;
}) {
  const slug = bookOf(id);
  const api = useWorkspaceApi();
  const markdown = id.endsWith(".md");
  const configId = "books/" + slug + "/config.yaml";
  const inputId = markdown ? id : configId;
  const snapshot = useQuery({
    queryKey: ["book-preview", api.workspace, inputId],
    queryFn: () => api.preview(inputId),
    enabled: online && !!slug,
    gcTime: 0,
  });
  const book = snapshot.data?.book;
  const [selected, setSelected] = useState<number>();
  const [depth, setDepth] = useState<TocDepth>();
  const initialChapter = book?.chapters.findIndex((chapter) => chapter.id === snapshot.data?.id);
  const index = selected ?? Math.max(0, initialChapter ?? 0);
  const chapter = book?.chapters[index];
  const renderId = chapter?.id ?? (markdown ? id : snapshot.data?.id);
  const renderSource = renderId === id ? source : (chapter?.source ?? snapshot.data?.source);
  const configDepth = id === configId && source !== undefined ? bookTocDepth(source) : null;
  const tocDepth = depth ?? configDepth ?? book?.tocDepth ?? (slug ? 2 : 0);
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();
  const frame = useRef<HTMLIFrameElement>(null);
  const scrollTop = useRef(0);
  const renderedId = useRef<string>(undefined);

  useEffect(() => {
    if (!renderId || renderSource === undefined) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { browserPreview } = await loadPreviewModule();
        if (cancelled) return;
        const next = await browserPreview(renderId, renderSource, tocDepth);
        if (cancelled) return;
        scrollTop.current =
          renderedId.current === renderId
            ? (frame.current?.contentDocument?.scrollingElement?.scrollTop ?? 0)
            : 0;
        renderedId.current = renderId;
        setHtml(next);
        setError(undefined);
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : String(error));
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [renderId, renderSource, tocDepth]);

  // The local Zenn CLI supplies the book page and its own chapter navigation.
  if (!online && !markdown) {
    return (
      <iframe
        id="side-preview"
        title="Zennの本のプレビュー"
        src={zennUrl + "/books/" + slug}
        className="min-h-0 w-full flex-1 bg-white"
      />
    );
  }

  const message = sourceError ?? error ?? (!markdown ? snapshot.error?.message : undefined);
  return (
    <>
      {book && (
        <div className="max-h-48 shrink-0 overflow-auto border-b p-3">
          <BookPreviewNavigation
            book={book}
            chapter={index}
            depth={tocDepth}
            onChapter={setSelected}
            onDepth={setDepth}
          />
        </div>
      )}
      {message && (
        <p role="alert" className="border-b bg-background px-4 py-3 text-sm text-destructive">
          {message}
        </p>
      )}
      {html ? (
        <iframe
          id="side-preview"
          ref={frame}
          title={slug ? "Zennの本のプレビュー" : "Zennの記事プレビュー"}
          srcDoc={html}
          sandbox={zennPreviewSandbox}
          className="min-h-0 w-full flex-1 bg-white"
          onLoad={() => {
            const scrollingElement = frame.current?.contentDocument?.scrollingElement;
            if (scrollingElement) scrollingElement.scrollTop = scrollTop.current;
          }}
        />
      ) : (
        !message && (
          <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
            プレビュー生成中…
          </p>
        )
      )}
    </>
  );
});
