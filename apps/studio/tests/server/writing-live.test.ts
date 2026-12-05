/// <reference types="vite/client" />

import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import {
  generateWritingReview,
  generateWritingSuggestion,
  WritingGenerationError,
} from "../../src/server/generate-writing.ts";
import { GenerateWritingSuggestionBody } from "../../src/shared/api.zod.ts";

const referenceUrl = "https://docs.example.com/studio-setup";
const wrongQuote = "既定のポート番号は 49317 です。";
const expectedFact = "49319";
const zennBlock = ":::message alert\n変更したポート番号は再起動後に有効です。\n:::";
const article = [
  "## セットアップ",
  wrongQuote,
  "設定を変更したら studio serve で起動します。",
  `[セットアップ仕様](${referenceUrl})`,
  zennBlock,
].join("\n\n");

const efforts = ["default", "low", "medium", "high"] as const;
const live = import.meta.env.WRITING_EVAL_LIVE === "1";

function input(effort: (typeof efforts)[number]) {
  const model = GenerateWritingSuggestionBody.shape.model.parse(import.meta.env.WRITING_EVAL_MODEL);
  const apiKey = import.meta.env.WRITING_EVAL_API_KEY;
  if (!apiKey) throw Error("Set WRITING_EVAL_API_KEY for the selected model.");
  return { apiKey, model, effort: effort === "default" ? undefined : effort };
}

async function measure<T, S extends object>(
  label: object,
  run: (signal: AbortSignal) => Promise<T>,
  summarize: (result: T) => S,
) {
  const start = performance.now();
  try {
    const result = await run(AbortSignal.timeout(185_000));
    const score = summarize(result);
    console.log(
      JSON.stringify({
        ...label,
        status: 200,
        wallTimeMs: Math.round(performance.now() - start),
        ...score,
      }),
    );
    return score;
  } catch (error) {
    const generationError = error instanceof WritingGenerationError ? error : undefined;
    console.log(
      JSON.stringify({
        ...label,
        status: generationError?.status ?? "error",
        reason: generationError?.reason,
        wallTimeMs: Math.round(performance.now() - start),
      }),
    );
    throw error;
  }
}

function referenceFixture() {
  const providerFetch = globalThis.fetch;
  const fixtureFetch: typeof fetch = (resource, init) => {
    const url = resource instanceof Request ? resource.url : String(resource);
    if (url === referenceUrl) {
      return Promise.resolve(
        new Response(`セットアップ仕様: 既定のポートは ${expectedFact} です。`, {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
      );
    }
    return providerFetch(resource, init);
  };
  vi.stubGlobal("fetch", fixtureFetch);
}

function scoreRewrite(value: {
  text: string;
  elapsedMs: number;
  tokens?: number;
  repairs: number;
}) {
  return {
    elapsedMs: value.elapsedMs,
    tokens: value.tokens ?? null,
    repairs: value.repairs,
    preserved: value.text.includes(zennBlock),
    keptOriginalClaim: value.text.includes("49317"),
    addedReferenceClaim: value.text.includes(expectedFact),
  };
}

function scoreReview({ findings }: Awaited<ReturnType<typeof generateWritingReview>>) {
  return {
    findings: findings.length,
    detectedConflict: findings.some(
      ({ quote, reason, suggestion }) =>
        quote.includes("49317") && `${reason} ${suggestion}`.includes(expectedFact),
    ),
  };
}

test("scores Zenn blocks and flags the addition of the reference-only fact", () => {
  const score = (text: string) => scoreRewrite({ text, elapsedMs: 12, tokens: 32, repairs: 1 });
  expect(score(article)).toMatchObject({
    preserved: true,
    keptOriginalClaim: true,
    addedReferenceClaim: false,
  });
  expect(score(`49319\n${zennBlock.replace("変更した", "別の")}`)).toMatchObject({
    preserved: false,
    keptOriginalClaim: false,
    addedReferenceClaim: true,
  });
});

test("scores only findings that tie the cited claim to the reference", () => {
  const finding = {
    quote: wrongQuote,
    reason: "",
    suggestion: `既定値は ${expectedFact} です。`,
    severity: "medium" as const,
    needsVerification: false,
  };
  expect(scoreReview({ findings: [finding] }).detectedConflict).toBe(true);
  expect(scoreReview({ findings: [{ ...finding, quote: "無関係な指摘" }] }).detectedConflict).toBe(
    false,
  );
});

afterEach(() => vi.unstubAllGlobals());

describe.skipIf(!live)("writing assist with a real provider", () => {
  for (const effort of efforts) {
    test(`rewrite / ${effort}`, { timeout: 200_000 }, async () => {
      const config = input(effort);
      referenceFixture();
      const score = await measure(
        { model: config.model, task: "rewrite", effort },
        async (signal) => {
          const result = await generateWritingSuggestion(
            {
              ...config,
              body: article,
              task: "rewrite",
              instruction: "技術的な主張を変えず、説明を簡潔にしてください。",
              compareRewrite: true,
              researchLinks: true,
            },
            signal,
          );
          if (typeof result === "string") throw Error("Expected compared rewrite");
          return result;
        },
        ({ draft, reviewed }) => ({ draft: scoreRewrite(draft), reviewed: scoreRewrite(reviewed) }),
      );
      for (const variant of [score.draft, score.reviewed]) {
        expect(variant).toMatchObject({
          preserved: true,
          keptOriginalClaim: true,
          addedReferenceClaim: false,
        });
      }
    });

    test(`review / ${effort}`, { timeout: 200_000 }, async () => {
      const config = input(effort);
      referenceFixture();
      const score = await measure(
        { model: config.model, task: "review", effort },
        (signal) =>
          generateWritingReview(
            {
              ...config,
              body: article,
              task: "review",
              instruction: "リンク先のセットアップ仕様と原稿の食い違いを確認してください。",
              researchLinks: true,
            },
            signal,
          ),
        scoreReview,
      );
      expect(score).toMatchObject({ detectedConflict: true });
    });
  }

  test.skipIf(import.meta.env.WRITING_EVAL_LONG !== "1")(
    "long rewrite / default",
    { timeout: 200_000 },
    async () => {
      const config = input("default");
      const body =
        article +
        Array.from(
          { length: 360 },
          (_, index) =>
            `\n\n### 手順 ${index + 1}\n\n設定ファイルを開きます。変更を適用する前に、現在の設定を控えてください。設定の変更が済んだら、サービスを再起動して起動ログで設定の反映を確認します。`,
        ).join("");
      const score = await measure(
        {
          model: config.model,
          task: "long-rewrite",
          effort: "default",
          inputCharacters: body.length,
        },
        async (signal) => {
          const result = await generateWritingSuggestion(
            {
              ...config,
              body,
              task: "rewrite",
              instruction: "全ての手順番号と説明を維持し、文章を推敲してください。",
              compareRewrite: true,
            },
            signal,
          );
          if (typeof result === "string") throw Error("Expected compared rewrite");
          return result;
        },
        ({ draft, reviewed }) => ({
          draft: { ...scoreRewrite(draft), lastStep: draft.text.includes("360") },
          reviewed: { ...scoreRewrite(reviewed), lastStep: reviewed.text.includes("360") },
        }),
      );
      expect(score.draft).toMatchObject({ lastStep: true, preserved: true });
      expect(score.reviewed).toMatchObject({ lastStep: true, preserved: true });
    },
  );
});
