import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceApi } from "@/lib/workspace-api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { coverUrl, coverBase64, maxCoverBytes, validateCover } from "../../shared/book-cover";

export function BookCover({
  book,
  title,
  revision,
  jpegRevision,
  online,
  disabled,
}: {
  book: string;
  title: string;
  revision?: string;
  jpegRevision?: string;
  online: boolean;
  disabled: boolean;
}) {
  const queryClient = useQueryClient();
  const api = useWorkspaceApi();
  const [candidate, setCandidate] = useState<{
    bytes: Uint8Array;
    url: string;
    revision: string | null;
  } | null>(null);
  const [viewing, setViewing] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (candidate) URL.revokeObjectURL(candidate.url);
    },
    [candidate],
  );
  const filename = !revision && jpegRevision ? "cover.jpeg" : "cover.png";
  const storedRevision = revision || jpegRevision;
  const image =
    candidate?.url ?? (storedRevision ? coverUrl(book, storedRevision, filename) : null);

  async function choose(file?: File) {
    if (!file) return;
    setMessage("");
    setPending(true);
    try {
      if (file.size > maxCoverBytes) throw Error("表紙は4MB以下のPNG画像を選んでください");
      const bytes = new Uint8Array(await file.arrayBuffer());
      validateCover(bytes);
      const decoded = await createImageBitmap(file);
      decoded.close();
      if (!mounted.current) return;
      // Keep the revision seen now, so a later refresh cannot hide another editor's change.
      setCandidate({
        bytes,
        url: URL.createObjectURL(new Blob([bytes], { type: "image/png" })),
        revision: revision ?? null,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "PNG画像を読み込めませんでした");
    } finally {
      setPending(false);
    }
  }

  async function generate() {
    setMessage("");
    setPending(true);
    try {
      const { generateCoverPng } = await import("@/lib/cover-image");
      const bytes = await generateCoverPng(title);
      if (!mounted.current) return;
      setCandidate({
        bytes,
        url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })),
        revision: revision ?? null,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "表紙を生成できませんでした");
    } finally {
      setPending(false);
    }
  }

  async function upload() {
    if (!candidate || pending || disabled) return;
    setPending(true);
    setMessage("");
    try {
      await api.updateBookCover(book, coverBase64(candidate.bytes), candidate.revision);
      await queryClient.invalidateQueries({ queryKey: ["library", api.workspace] });
      setCandidate(null);
      setMessage(online ? "選択中のブランチに表紙を保存しました" : "表紙を保存しました");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "表紙を保存できませんでした");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="本の表紙" className="grid gap-2 rounded-md border p-3 text-sm">
      <h2 className="font-semibold">表紙</h2>
      <p>{storedRevision ? `${filename} があります` : "cover.png はありません"}</p>
      <p className="text-xs text-muted-foreground">PNG・4MBまで</p>
      {image && (
        <Button
          type="button"
          variant="ghost"
          className="h-auto p-0"
          onClick={() => setViewing(true)}
          aria-label="表紙をプレビュー"
        >
          <img src={image} alt="本の表紙" className="max-h-48 w-full object-contain" />
        </Button>
      )}
      {/* The native picker shows the browser's own language; the label is the visible control. */}
      <Label
        htmlFor="book-cover-file"
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className:
            "cursor-pointer justify-center has-[+input:disabled]:pointer-events-none has-[+input:disabled]:opacity-50 has-[+input:focus-visible]:ring-[3px] has-[+input:focus-visible]:ring-ring/50",
        })}
      >
        {storedRevision ? "表紙を差し替える" : "表紙の画像を選ぶ"}
      </Label>
      <input
        id="book-cover-file"
        type="file"
        accept="image/png,.png"
        disabled={disabled || pending}
        className="sr-only"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {!storedRevision && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || pending}
          onClick={generate}
        >
          タイトルから表紙を生成
        </Button>
      )}
      {candidate && (
        <>
          <p>選択した画像は、まだ保存されていません。</p>
          <Button type="button" disabled={disabled || pending} onClick={upload}>
            表紙を保存
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => setCandidate(null)}
          >
            選択を取り消す
          </Button>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        保存した cover.png はDashboardとPDFの表紙に使います。本文の保存とは別に反映されます。
      </p>
      {message && <p role="status">{message}</p>}
      <Dialog open={viewing} onOpenChange={setViewing}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>表紙プレビュー</DialogTitle>
            <DialogDescription>
              {candidate ? "保存前の画像です" : `books/${book}/${filename}`}
            </DialogDescription>
          </DialogHeader>
          {image && (
            <img
              src={image}
              alt="表紙の拡大プレビュー"
              className="max-h-[70dvh] w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
