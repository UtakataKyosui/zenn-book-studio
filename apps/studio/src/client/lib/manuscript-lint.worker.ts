import "./lint-worker-environment";
import { checkManuscript, fixManuscript, type FixSettings } from "./manuscript-linter";
import type { RepositoryLint } from "../../shared/repository-lint";

type Request =
  | { source: string; enabled: RepositoryLint; fix?: undefined }
  | { source: string; enabled: RepositoryLint; fix: FixSettings };

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    self.postMessage(
      data.fix
        ? await fixManuscript(data.source, data.enabled, data.fix)
        : await checkManuscript(data.source, data.enabled),
    );
  } catch (error) {
    console.error("Manuscript check failed:", error);
    self.postMessage({
      error: "原稿をチェックできませんでした。再読み込みして再試行してください。",
    });
  }
};
