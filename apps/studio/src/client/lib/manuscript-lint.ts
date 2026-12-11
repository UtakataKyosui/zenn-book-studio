import type { NotationRule } from "./unify-notation";

export interface ManuscriptIssue {
  engine: "MarkdownLint" | "Textlint";
  rule: string;
  message: string;
  line: number;
  column: number;
}

export interface ManuscriptLintResult {
  issues: ManuscriptIssue[];
}

/** Each check owns its worker so closing the dialog cancels even CPU-bound rules. */
export function lintManuscript(
  source: string,
  enabled: RepositoryLint,
  signal: AbortSignal,
): Promise<ManuscriptLintResult> {
  return runWorker<ManuscriptLintResult>({ source, enabled }, signal);
}

export interface FixedSource extends ManuscriptLintResult {
  source: string;
  wrapped: number;
  unified: number;
  fixed: number;
}

/** Wraps the writer's terms and applies the fixes Lint can make, in a worker of its own. */
export function fixManuscriptSource(
  source: string,
  enabled: RepositoryLint,
  fix: { terms: string[]; notation?: NotationRule[]; autofix: boolean },
  signal: AbortSignal,
): Promise<FixedSource> {
  return runWorker<FixedSource>({ source, enabled, fix }, signal);
}

function runWorker<Result>(message: object, signal: AbortSignal): Promise<Result> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Cancelled", "AbortError"));
    const worker = new Worker(new URL("./manuscript-lint.worker.ts", import.meta.url), {
      type: "module",
    });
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
      reject(Error("原稿チェックが時間内に完了しませんでした。原稿を短くして再試行してください。"));
    }, 60_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<Result & { error?: string }>) => {
      finish();
      if (data.error) reject(Error(data.error));
      else resolve(data);
    };
    worker.onerror = (event) => {
      console.error("Manuscript lint worker failed:", event.message);
      finish();
      reject(Error("校正用ファイルを読み込めませんでした。通信状況を確認して再試行してください。"));
    };
    worker.postMessage(message);
  });
}
import type { RepositoryLint } from "../../shared/repository-lint";
