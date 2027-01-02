import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { canShowPdf, openPdf } from "@/lib/desktop";

/** Shows a PDF, or offers the system's application where the web view has no PDF viewer. */
export function PdfFrame({
  id,
  title,
  url,
  name,
  className,
}: {
  id: string;
  title: string;
  url: string;
  name: string;
  className: string;
}) {
  const [error, setError] = useState("");
  if (canShowPdf()) return <iframe id={id} title={title} src={url} className={className} />;
  return (
    <div id={id} className="grid place-content-center justify-items-center gap-3 p-6 text-sm">
      <p>PDF を作成しました。この画面では表示できないため、既定のアプリで開いてください。</p>
      <Button
        onClick={() => {
          setError("");
          openPdf(url, name).catch((cause: unknown) => setError(String(cause)));
        }}
      >
        <ExternalLink />
        既定のアプリで開く
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
