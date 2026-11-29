import { ModelRouterLanguageModel, ModelsDevGateway } from "@mastra/core/llm";
import type { z } from "zod";
import type { GenerateWritingSuggestionBody } from "../shared/api.zod.ts";
import { writingInstructions, writingPrompt } from "../shared/writing-assist.ts";

export const invalidWritingRequest = "モデル、API キー、本文の文字数を確認してください";

class WritingModelGateway extends ModelsDevGateway {
  override buildUrl(model: string) {
    // User-supplied keys must go to the corresponding provider's public API.
    if (model.startsWith("anthropic/")) return "https://api.anthropic.com/v1";
    if (model.startsWith("openai/")) return "https://api.openai.com/v1";
    throw Error("Unsupported writing model provider");
  }
}

const writingGateway = new WritingModelGateway();

export class WritingGenerationError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function finishReason(value: unknown) {
  // Router adapters can return a structured finish reason from newer provider SDKs.
  return value && typeof value === "object" && "unified" in value ? value.unified : value;
}

export async function generateWritingSuggestion(
  { model, apiKey, task, body, instruction }: z.output<typeof GenerateWritingSuggestionBody>,
  disconnected: AbortSignal,
) {
  if (!body.trim()) throw new WritingGenerationError("原稿の本文を入力してください", 400);
  const timeout = AbortSignal.timeout(90_000);
  try {
    const selected = new ModelRouterLanguageModel({ id: model, apiKey }, [writingGateway]);
    const response = await selected.doGenerate({
      prompt: [
        { role: "system", content: writingInstructions },
        { role: "user", content: [{ type: "text", text: writingPrompt(task, body, instruction) }] },
      ],
      abortSignal: AbortSignal.any([timeout, disconnected]),
      maxOutputTokens: 8192,
      providerOptions: { openai: { store: false } },
    });
    const reader = response.stream.getReader();
    let suggestion = "";
    let finished = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.type === "text-delta") suggestion += value.delta;
        if (value.type === "error") throw value.error;
        if (value.type === "finish") {
          const reason = finishReason(value.finishReason);
          if (reason === "length") {
            throw new WritingGenerationError(
              "提案が長すぎます。原稿を短くして再試行してください",
              422,
            );
          }
          finished = reason === "stop";
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (finished && suggestion.trim()) return suggestion.trim();
  } catch (error) {
    if (error instanceof WritingGenerationError) throw error;
    if (timeout.aborted)
      throw new WritingGenerationError("モデルの応答がタイムアウトしました", 504);
  }
  throw new WritingGenerationError(
    "提案を取得できませんでした。API キー、モデルへのアクセス権、API の利用枠を確認してください",
    502,
  );
}
