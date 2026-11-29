import type { PdfInput } from "./pdf.worker.ts";

export function browserPdf(input: PdfInput): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      finish();
      reject(
        Error("PDFの生成が時間内に終わりませんでした。章や画像の量を減らして再試行してください"),
      );
    }, 120_000);
    worker.onmessage = (event: MessageEvent<{ pdf?: Uint8Array<ArrayBuffer>; error?: string }>) => {
      finish();
      if (event.data.pdf) resolve(new Blob([event.data.pdf], { type: "application/pdf" }));
      else reject(Error("PDFを生成できません: " + event.data.error));
    };
    worker.onerror = () => {
      finish();
      reject(Error("組版エンジンを読み込めませんでした。再読み込みしてお試しください"));
    };
    worker.postMessage(input);
  });
}
