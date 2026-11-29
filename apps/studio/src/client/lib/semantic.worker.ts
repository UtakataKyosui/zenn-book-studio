import { env, pipeline } from "@huggingface/transformers";
import { passages, similarity, type SearchDocument, type SearchReply } from "./semantic-search";

// Only model assets are downloaded. Inference and manuscript processing stay inside this worker.
env.allowLocalModels = false;
env.backends.onnx.wasm!.numThreads = 1;

const reply = (message: SearchReply) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<{ query: string; documents: SearchDocument[] }>) => {
  try {
    reply({ progress: "意味検索モデルを読み込み中…（初回はダウンロードします）" });
    const extractor = await pipeline("feature-extraction", "Xenova/multilingual-e5-small", {
      revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78",
      device: "wasm",
      dtype: "q8",
    });
    const embed = async (text: string) => {
      const result = await extractor(text, { pooling: "mean", normalize: true });
      return Array.from(result.data, Number);
    };
    const query = await embed("query: " + data.query.slice(0, 400));
    const scores: { id: string; score: number }[] = [];
    for (const [index, document] of data.documents.entries()) {
      const chunks = passages(document.title, document.sources);
      let score = -1;
      for (const [chunkIndex, text] of chunks.entries()) {
        reply({
          progress: `意味を調べています… ${index + 1}/${data.documents.length} 件（${chunkIndex + 1}/${chunks.length}）`,
        });
        score = Math.max(score, similarity(query, await embed("passage: " + text)));
      }
      scores.push({ id: document.id, score });
    }
    await extractor.dispose();
    reply({
      ids: scores
        .sort((a, b) => b.score - a.score)
        .slice(0, 20)
        .map(({ id }) => id),
    });
  } catch {
    reply({
      error:
        "意味検索に失敗しました。モデルのダウンロードやメモリの状態を確認し、再試行してください。通常の検索は引き続き使えます。",
    });
  }
};
