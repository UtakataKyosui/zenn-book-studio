import type { SuggestionFailure } from "@utakatakyosui/zenn-manuscript";

export type WritingFailure = SuggestionFailure;

export class WritingGenerationError extends Error {
  readonly status: number;
  /** Set for validation failures, which survive serialization across workflow steps. */
  readonly reason?: WritingFailure | "length";

  constructor(message: string, status: number, reason?: WritingFailure | "length") {
    super(message);
    this.name = "WritingGenerationError";
    this.status = status;
    this.reason = reason;
  }
}

/** The suggestion lost a Zenn block. `suggestion` is the model output with the markers it saw. */
export class ZennNotationError extends WritingGenerationError {
  declare readonly reason: "zenn-notation";
  readonly suggestion: string;

  constructor(suggestion: string) {
    super(
      "提案が原稿の Zenn 記法を保持できませんでした。もう一度生成してください",
      422,
      "zenn-notation",
    );
    this.name = "ZennNotationError";
    this.suggestion = suggestion;
  }
}

export function rejected(failure: WritingFailure, marked: string) {
  if (failure === "zenn-notation") return new ZennNotationError(marked);
  return new WritingGenerationError(
    "提案に YAML ヘッダーが含まれています。もう一度生成してください",
    422,
    failure,
  );
}

/** Workflow results carry errors as plain objects; this restores the ones shown to the user. */
export function fromWorkflowError(error: unknown) {
  const cause = (error as { cause?: unknown } | undefined)?.cause ?? error;
  const { name, message, status, reason, suggestion } = (cause ?? {}) as Record<string, unknown>;
  if (name === "ZennNotationError" && typeof suggestion === "string")
    return new ZennNotationError(suggestion);
  if (
    name === "WritingGenerationError" &&
    typeof message === "string" &&
    typeof status === "number"
  )
    return new WritingGenerationError(message, status, reason as WritingGenerationError["reason"]);
  return Error("Rewrite workflow failed");
}
