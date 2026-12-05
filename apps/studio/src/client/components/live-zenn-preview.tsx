import { memo, useEffect, useRef, useState } from "react";
import { loadPreviewModule } from "@/lib/preview-module";

export const zennPreviewSandbox =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";

export type PreviewLayout = "modal" | "side";

export const LiveZennPreview = memo(function LiveZennPreview({
  id,
  source,
  sourceError,
}: {
  id: string;
  source: string | undefined;
  sourceError: string | undefined;
}) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();
  const frame = useRef<HTMLIFrameElement>(null);
  const scrollTop = useRef(0);

  useEffect(() => {
    if (source === undefined) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { browserPreview } = await loadPreviewModule();
        if (cancelled) return;
        const next = await browserPreview(id, source);
        if (cancelled) return;
        scrollTop.current = frame.current?.contentDocument?.scrollingElement?.scrollTop ?? 0;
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
  }, [id, source]);

  const message = sourceError ?? error;
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="side-preview-heading">
      <div className="pane-heading">
        <h2 id="side-preview-heading">Zennプレビュー</h2>
      </div>
      <div className="side-preview-surface flex flex-col overflow-hidden rounded-lg border bg-card">
        {message && (
          <p role="alert" className="border-b bg-background px-4 py-3 text-sm text-destructive">
            {message}
          </p>
        )}
        {html ? (
          <iframe
            id="side-preview"
            ref={frame}
            title="執筆中のZennプレビュー"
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
      </div>
    </section>
  );
});
