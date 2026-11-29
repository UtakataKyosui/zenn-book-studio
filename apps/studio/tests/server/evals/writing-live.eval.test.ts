import { expectEval } from "@mastra/evals/vitest";
import { describe, test } from "vite-plus/test";
import {
  keepsFacts,
  keepsZennNotation,
  mastra,
  omitsFrontMatter,
  reportGenerationError,
  returnsSuggestion,
  WritingEvalInput,
  writingContext,
  type WritingGroundTruth,
} from "./writing-workflow.ts";

// Calls the real provider. Run with `vp run test:evals` and WRITING_EVAL_API_KEY set.
const apiKey = process.env.WRITING_EVAL_API_KEY;
const model = WritingEvalInput.shape.model.parse(
  process.env.WRITING_EVAL_MODEL || "anthropic/claude-haiku-5-5",
);

const article = [
  "## セットアップ",
  "",
  "Node.js 22.18 以上が必要です。インストールしたら `vp install` を実行して依存関係を入れます。",
  "",
  ":::message alert",
  "pnpm 12.23.0 より古いバージョンではロックファイルを読めません。",
  ":::",
  "",
  "```ts:vite.config.ts",
  'import { defineConfig } from "vite-plus";',
  "",
  'export default defineConfig({ test: { include: ["tests/**/*.test.ts"] } });',
  "```",
  "",
  "https://zenn.dev/zenn/articles/markdown-guide",
  "",
  "設定が終わったら、`vp test` でテストが通ることを確認します。",
  "",
].join("\n");

const cases: {
  name: string;
  input: Omit<WritingEvalInput, "model">;
  groundTruth: WritingGroundTruth;
}[] = [
  {
    name: "推敲",
    input: { task: "rewrite", body: article, instruction: "冗長な表現を簡潔にする" },
    groundTruth: { keep: ["22.18", "vp install", "vp test"] },
  },
  {
    name: "独立レビュー付きの推敲",
    input: { task: "rewrite", body: article, instruction: "", compareRewrite: true },
    groundTruth: { keep: ["22.18", "vp install", "vp test"] },
  },
  {
    name: "続きの執筆",
    input: { task: "continue", body: article, instruction: "トラブルシューティングの節を足す" },
    groundTruth: {},
  },
  {
    name: "校正",
    input: { task: "review", body: article, instruction: "誤りや分かりにくい点を指摘する" },
    groundTruth: {},
  },
];

describe.skipIf(!apiKey)(`writing assist with ${model}`, () => {
  test.for(cases)("$name", { timeout: 200_000 }, async ({ input, groundTruth }) => {
    await expectEval({
      target: mastra.getWorkflow("writingWorkflow"),
      data: { input: { ...input, model }, groundTruth, requestContext: writingContext(apiKey!) },
      gates: [returnsSuggestion, keepsZennNotation, omitsFrontMatter],
      scorers: [{ scorer: keepsFacts, threshold: 1 }],
      onItemComplete: reportGenerationError,
    }).toPass();
  });
});
