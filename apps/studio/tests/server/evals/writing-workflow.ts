import { createScorer, type ScorerRun } from "@mastra/core/evals";
import { Mastra } from "@mastra/core/mastra";
import { RequestContext } from "@mastra/core/request-context";
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { protectMarkdown, splitManuscript } from "@utakatakyosui/zenn-manuscript";
import { z } from "zod";
import { generateWritingSuggestion } from "../../../src/server/generate-writing.ts";
import { GenerateWritingSuggestionBody } from "../../../src/shared/api.zod.ts";

export const WritingEvalInput = GenerateWritingSuggestionBody.omit({ apiKey: true });
export type WritingEvalInput = z.input<typeof WritingEvalInput>;

const WritingEvalOutput = z.object({ suggestion: z.string() });

/** Facts the suggestion must keep verbatim, such as versions, identifiers and URLs. */
export type WritingGroundTruth = { keep?: string[] };

// Runs the same code path as the API route, so evals cover Zenn block protection and validation.
const generate = createStep({
  id: "generate-writing",
  inputSchema: WritingEvalInput,
  outputSchema: WritingEvalOutput,
  execute: async ({ inputData, requestContext, abortSignal }) => {
    const apiKey = requestContext.get("apiKey");
    if (typeof apiKey !== "string") throw Error("Pass the API key through requestContext");
    const result = await generateWritingSuggestion({ ...inputData, apiKey }, abortSignal);
    return { suggestion: typeof result === "string" ? result : result.reviewed.text };
  },
});

const writingWorkflow = createWorkflow({
  id: "writing-workflow",
  inputSchema: WritingEvalInput,
  outputSchema: WritingEvalOutput,
})
  .then(generate)
  .commit();

export const mastra = new Mastra({ workflows: { writingWorkflow }, logger: false });

export const writingContext = (apiKey: string) => new RequestContext<unknown>([["apiKey", apiKey]]);

type StepFailure = { status?: string; error?: { message?: string; status?: number } };

/** Logs why the generation step failed, since gates only show a score of 0. */
export function reportGenerationError({ targetResult }: { targetResult: unknown }) {
  const step = (targetResult as { scoringData?: { stepResults?: Record<string, StepFailure> } })
    .scoringData?.stepResults?.[generate.id];
  if (step?.status === "failed") {
    console.error(`${generate.id} failed (${step.error?.status}): ${step.error?.message}`);
  }
}

type WritingOutput = z.output<typeof WritingEvalOutput> | undefined;
type WritingRun = ScorerRun<WritingEvalInput, WritingOutput>;

// A failed workflow run has no output; every scorer gives it 0.
const suggestionOf = (run: WritingRun) => run.output?.suggestion.trim() ?? "";

const writingScorer = (id: string, description: string, score: (run: WritingRun) => number) =>
  createScorer<WritingEvalInput, WritingOutput>({ id, description }).generateScore(({ run }) =>
    score(run),
  );

export const returnsSuggestion = writingScorer(
  "returns-suggestion",
  "The workflow returned a non-empty suggestion.",
  (run) => (suggestionOf(run) ? 1 : 0),
);

export const keepsZennNotation = writingScorer(
  "keeps-zenn-notation",
  "Share of the manuscript's Zenn blocks that appear unchanged in a rewrite or continuation.",
  (run) => {
    const suggestion = suggestionOf(run);
    if (!suggestion || !run.input) return 0;
    if (run.input.task === "review") return 1;
    const blocks = protectMarkdown(run.input.body).blocks.map(({ raw }) => raw.trim());
    if (!blocks.length) return 1;
    return blocks.filter((raw) => suggestion.includes(raw)).length / blocks.length;
  },
);

export const omitsFrontMatter = writingScorer(
  "omits-front-matter",
  "The suggestion does not start with a YAML header.",
  (run) => {
    const suggestion = suggestionOf(run);
    return suggestion && !splitManuscript(suggestion).metadata ? 1 : 0;
  },
);

export const keepsFacts = writingScorer(
  "keeps-facts",
  "Share of groundTruth.keep strings that appear in the suggestion.",
  (run) => {
    const suggestion = suggestionOf(run);
    const facts: string[] = (run.groundTruth as WritingGroundTruth | undefined)?.keep ?? [];
    if (!facts.length) return suggestion ? 1 : 0;
    return facts.filter((fact) => suggestion.includes(fact)).length / facts.length;
  },
);
