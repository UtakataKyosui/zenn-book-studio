import { runEvals } from "@mastra/core/evals";
import { expectEvals } from "@mastra/evals/vitest";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  keepsFacts,
  keepsZennNotation,
  mastra,
  omitsFrontMatter,
  returnsSuggestion,
  writingContext,
  type WritingEvalInput,
} from "./writing-workflow.ts";

// Scripted models stand in for Claude so these evals check the pipeline without API keys.
type ScriptedModel = (input: { manuscript: string }) => string;

function useModel(reply: ScriptedModel) {
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const request = (await new Request(input, init).json()) as {
      messages: { content: { text: string }[] }[];
    };
    return Response.json({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text: reply(JSON.parse(request.messages[0].content[0].text)) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 12, output_tokens: 4 },
    });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const manuscript = [
  "Node.js 22 以上をインストールしてから、次のコマンドを実行します。",
  "",
  ":::message",
  "Windows では WSL を使ってください。",
  ":::",
  "",
  "```ts:vite.config.ts",
  'import { defineConfig } from "vite-plus";',
  "```",
  "",
  "https://zenn.dev/zenn/articles/markdown-guide",
  "",
].join("\n");

const rewrite = (body: string): WritingEvalInput => ({
  model: "anthropic/claude-haiku-5-5",
  task: "rewrite",
  body,
  instruction: "文体を揃える",
});

const target = mastra.getWorkflow("writingWorkflow");
const requestContext = writingContext("test-key");
const gates = [returnsSuggestion, keepsZennNotation, omitsFrontMatter];

test("推敲は Zenn 記法と事実を保ったまま提案を返す", { timeout: 30_000 }, async () => {
  useModel(({ manuscript }) => manuscript.replace("実行します", "実行してください"));
  const result = await expectEvals({
    target,
    data: [
      { input: rewrite(manuscript), groundTruth: { keep: ["Node.js 22"] }, requestContext },
      { input: rewrite("Zenn では :::details で折りたたみを書けます。"), requestContext },
    ],
    gates,
    scorers: [{ scorer: keepsFacts, threshold: 1 }],
  }).toPass();
  expect(result.summary.totalItems).toBe(2);
});

test("Zenn 記法を消した提案は評価で不合格になる", { timeout: 30_000 }, async () => {
  useModel(({ manuscript }) => manuscript.replace(/```zenn-preserved\n[^\n]*\n```/g, ""));
  const result = await runEvals({
    target,
    data: [{ input: rewrite(manuscript), requestContext }],
    gates,
    scorers: [],
  });
  expect(result).toHaveVerdict("failed");
  expect(result).not.toPassGates();
});

test("YAML ヘッダーを付けた提案はゲートで検出される", { timeout: 30_000 }, async () => {
  useModel(({ manuscript }) => `---\ntitle: 推敲案\n---\n\n${manuscript}`);
  const result = await runEvals({
    target,
    data: [{ input: rewrite(manuscript), requestContext }],
    gates,
    scorers: [],
  });
  expect(result).toHaveVerdict("failed");
  expect(result.gateResults).toContainEqual({ id: "omits-front-matter", passed: false, score: 0 });
});
