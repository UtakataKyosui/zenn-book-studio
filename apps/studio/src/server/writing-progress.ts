import { writingProgressType, type WritingProgressEvent } from "../shared/writing-progress.ts";
import { generateWritingSuggestion, WritingGenerationError } from "./generate-writing.ts";

/** Streams a rewrite's progress as NDJSON, ending with the result or an error. */
export function streamWritingSuggestion(
  input: Parameters<typeof generateWritingSuggestion>[0],
  disconnected: AbortSignal,
) {
  const cancellation = new AbortController();
  const signal = AbortSignal.any([disconnected, cancellation.signal]);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: WritingProgressEvent) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const result = await generateWritingSuggestion(input, signal, (stage) =>
          send({ type: "progress", stage }),
        );
        send({ type: "result", result });
      } catch (error) {
        send({
          type: "error",
          message:
            error instanceof WritingGenerationError ? error.message : "提案を取得できませんでした",
        });
      } finally {
        if (!cancellation.signal.aborted) controller.close();
      }
    },
    cancel() {
      cancellation.abort();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": writingProgressType,
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
