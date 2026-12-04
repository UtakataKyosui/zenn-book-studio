/** Runs a Workers AI model and returns its result. */
export type WorkersAiRun = (model: string, input: object, signal: AbortSignal) => Promise<unknown>;

/** The Worker's Workers AI binding. */
export interface WorkersAiBinding {
  run(model: string, input: object): Promise<unknown>;
}

export interface JudgeInput {
  manuscript: string;
  draft: string;
}

/** Returns why the draft should be regenerated, or nothing when it may be shown. */
export type WritingJudge = (input: JudgeInput, signal: AbortSignal) => Promise<string | undefined>;

export const judgeModel = "@cf/cloudflare/clef-flash";

/** Below this probability of "yes", the draft is regenerated once. */
export const judgeThreshold = 0.3;

const questions = {
  meaning_kept: {
    type: "noul",
    instructions:
      "draft は manuscript を推敲した文章です。draft は manuscript の技術的な内容（コード、コマンド、数値、手順、主張）を変えずに保っているか",
  },
  no_additions: {
    type: "noul",
    instructions: "draft は manuscript にない事実・主張・手順を書き足していないか",
  },
} as const;

const problems: Record<keyof typeof questions, string> = {
  meaning_kept:
    "推敲で原稿の技術的な内容（コード、コマンド、数値、手順、主張）が変わった可能性があります。",
  no_additions: "推敲で原稿にない事実・主張・手順が書き足された可能性があります。",
};

const probability = (answers: unknown, id: keyof typeof questions) => {
  const value = (answers as Record<string, { noul?: unknown } | undefined> | undefined)?.[id]?.noul;
  return typeof value === "number" && value >= 0 && value <= 1 ? value : undefined;
};

/**
 * Asks Clef whether the draft keeps the manuscript's meaning. A failed or unreadable judgment
 * lets the draft through: the free Workers AI allocation can run out.
 */
export function clefJudge(run: WorkersAiRun): WritingJudge {
  return async ({ manuscript, draft }, signal) => {
    let result: unknown;
    try {
      result = await run(
        judgeModel,
        { model: "clef-flash", state: { manuscript, draft }, questions },
        signal,
      );
    } catch {
      return undefined;
    }
    const answers = (result as { answers?: unknown } | undefined)?.answers;
    const failed = (Object.keys(questions) as (keyof typeof questions)[]).filter((id) => {
      const value = probability(answers, id);
      return value !== undefined && value < judgeThreshold;
    });
    return failed.length ? failed.map((id) => problems[id]).join("\n") : undefined;
  };
}

/** Stops waiting when the request is aborted, though the binding cannot cancel the inference. */
export const workersAiBinding =
  (ai: WorkersAiBinding): WorkersAiRun =>
  async (model, input, signal) => {
    signal.throwIfAborted();
    let stop!: () => void;
    const aborted = new Promise<never>((_, reject) => {
      stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
    });
    try {
      return await Promise.race([ai.run(model, input), aborted]);
    } finally {
      signal.removeEventListener("abort", stop);
    }
  };

/** The Workers AI REST API, for running outside a Worker. */
export const workersAiRest =
  (accountId: string, apiToken: string): WorkersAiRun =>
  async (model, input, signal) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal,
      },
    );
    if (!response.ok) throw Error(`Workers AI responded with ${response.status}`);
    return ((await response.json()) as { result?: unknown }).result;
  };

/** The judge configured by `WORKERS_AI_ACCOUNT_ID` and `WORKERS_AI_API_TOKEN`, if both are set. */
export function judgeFromEnv(env: Record<string, string | undefined>) {
  const accountId = env.WORKERS_AI_ACCOUNT_ID;
  const apiToken = env.WORKERS_AI_API_TOKEN;
  return accountId && apiToken ? clefJudge(workersAiRest(accountId, apiToken)) : undefined;
}
