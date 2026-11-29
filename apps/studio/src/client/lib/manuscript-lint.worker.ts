import "./lint-worker-environment";
import { checkManuscript } from "./manuscript-linter";
import type { RepositoryLint } from "../../shared/repository-lint";

self.onmessage = async ({ data }: MessageEvent<{ source: string; enabled: RepositoryLint }>) => {
  try {
    self.postMessage(await checkManuscript(data.source, data.enabled));
  } catch (error) {
    console.error("Manuscript check failed:", error);
    self.postMessage({
      error: "原稿をチェックできませんでした。再読み込みして再試行してください。",
    });
  }
};
