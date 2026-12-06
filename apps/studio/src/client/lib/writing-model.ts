import type { z } from "zod";
import type { GenerateWritingSuggestionBody, GetWritingKeysResponse } from "../../shared/api.zod";
import { writingProvider } from "../../shared/writing-assist";

type WritingModel = z.input<typeof GenerateWritingSuggestionBody>["model"];

/** What `/api/writing-keys` reports; `undefined` while it is unknown or when there is no server to ask. */
export type WritingKeys = z.infer<typeof GetWritingKeysResponse> | undefined;

export const defaultWritingModel: WritingModel = "anthropic/claude-sonnet-5-5";
export const defaultWorkersAiModel: WritingModel = "workers-ai/@cf/openai/gpt-oss-120b";

/** Whether Workers AI can be called without the writer entering anything. */
export function workersAiUsable(keys: WritingKeys) {
  return keys?.workersAi === true;
}

/** Whether a request with this model could be sent without the writer entering anything. */
export function modelReady(model: WritingModel, keys: WritingKeys) {
  const provider = writingProvider(model);
  return provider === "workers-ai" ? workersAiUsable(keys) : keys?.[provider] === true;
}

/**
 * The model the dialog starts with. The model the writer chose last time wins, unless it is a
 * Workers AI model that cannot be used here. With no choice yet, Claude is the default, and
 * Workers AI stands in only when Claude has no saved key and Workers AI is usable.
 * Pair the result with `modelReady` to decide whether the pre-save check runs on its own.
 */
export function resolveWritingModel(remembered: WritingModel | null, keys: WritingKeys) {
  if (remembered) {
    return writingProvider(remembered) !== "workers-ai" || workersAiUsable(keys)
      ? remembered
      : defaultWritingModel;
  }
  return !modelReady(defaultWritingModel, keys) && workersAiUsable(keys)
    ? defaultWorkersAiModel
    : defaultWritingModel;
}
