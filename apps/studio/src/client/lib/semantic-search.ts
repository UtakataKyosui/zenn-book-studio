export interface SearchDocument {
  id: string;
  title: string;
  sources: string[];
}

/** Small overlapping passages keep Japanese text inside the embedding model's token limit. */
export function passages(title: string, sources: string[]) {
  const result = [title];
  for (const source of sources) {
    for (let offset = 0; offset < source.length; offset += 320) {
      const text = source.slice(offset, offset + 400).trim();
      if (text) result.push(`${title.slice(0, 80)}\n${text}`);
    }
  }
  return result;
}

export function similarity(left: number[], right: number[]) {
  return left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
}

export interface SearchReply {
  progress?: string;
  ids?: string[];
  error?: string;
}

/** A job owns its worker. Cancelling or leaving the Dashboard destroys manuscript embeddings. */
export function semanticSearch(
  query: string,
  documents: SearchDocument[],
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<string[]> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Cancelled", "AbortError"));
    const worker = new Worker(new URL("./semantic.worker.ts", import.meta.url), { type: "module" });
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      finish();
      reject(new DOMException("Cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      finish();
      reject(
        Error("意味検索が時間内に完了しませんでした。通常の検索を利用するか、再試行してください。"),
      );
    }, 600_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<SearchReply>) => {
      if (data.progress) onProgress(data.progress);
      else {
        finish();
        if (data.ids) resolve(data.ids);
        else reject(Error(data.error ?? "意味検索に失敗しました。"));
      }
    };
    worker.onerror = () => {
      finish();
      reject(Error("意味検索モデルを読み込めませんでした。通信状況を確認して再試行してください。"));
    };
    worker.postMessage({ query, documents });
  });
}
