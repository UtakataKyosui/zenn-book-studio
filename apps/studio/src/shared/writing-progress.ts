import { z } from "zod";
import { GenerateWritingSuggestionResponse } from "./api.zod.ts";

export const writingProgressType = "application/x-ndjson";
const WritingStage = z.enum(["research", "draft", "review", "validate", "repair"]);
export type WritingStage = z.infer<typeof WritingStage>;

export const WritingProgressEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("progress"), stage: WritingStage }),
  z.object({
    type: z.literal("result"),
    result: z.union([GenerateWritingSuggestionResponse, z.string()]),
  }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type WritingProgressEvent = z.infer<typeof WritingProgressEvent>;
