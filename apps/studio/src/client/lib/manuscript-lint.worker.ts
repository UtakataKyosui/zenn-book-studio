import "./lint-worker-environment";
import { checkManuscript } from "./manuscript-linter";

self.onmessage = async ({ data }: MessageEvent<string>) => {
  try {
    self.postMessage(await checkManuscript(data));
  } catch (error) {
    console.error("Manuscript check failed:", error);
    self.postMessage({
      error: "原稿をチェックできませんでした。再読み込みして再試行してください。",
    });
  }
};
