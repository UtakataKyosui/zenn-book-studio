import { afterEach, expect, test, vi } from "vite-plus/test";
import { generateWritingSuggestion } from "../../src/server/generate-writing.ts";
import { GenerateWritingSuggestionResponse } from "../../src/shared/api.zod.ts";
import { WritingProgressEvent } from "../../src/shared/writing-progress.ts";
import { streamWritingComparison } from "../../src/server/writing-progress.ts";

const draft = { task: "review", body: "編集中の原稿", instruction: "用語を統一する" } as const;
const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each([
  ["claude-sonnet-5-5", "gpt-6.2-sol"],
  ["claude-opus-5-5", "gpt-6.2-astra"],
  ["claude-haiku-5-5", "gpt-6-luna"],
  ["claude-fable-5-2", "gpt-6.1-terra"],
  ["claude-sonnet-4-6", "gpt-5.4-mini"],
] as const)("Mastra routes %s and %s using their request keys", async (claude, gpt) => {
  vi.stubEnv("ANTHROPIC_BASE_URL", "https://unused.example/v1");
  vi.stubEnv("OPENAI_BASE_URL", "https://unused.example/v1");
  const sent = new Map<string, { key: string | null; request: unknown }>();
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const anthropic = request.url === "https://api.anthropic.com/v1/messages";
    sent.set(request.url, {
      key: request.headers.get(anthropic ? "x-api-key" : "authorization"),
      request: await request.json(),
    });
    if (anthropic) {
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: claude,
        content: [{ type: "text", text: "Claude の提案" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 4 },
      });
    }
    return Response.json({
      id: "resp_test",
      object: "response",
      created_at: 1,
      model: gpt,
      status: "completed",
      output: [
        {
          id: "msg_test",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: "GPT の提案", annotations: [], logprobs: [] }],
        },
      ],
      usage: { input_tokens: 12, output_tokens: 4, total_tokens: 16 },
    });
  });
  const results = await Promise.all([
    generateWritingSuggestion(
      { ...draft, model: `anthropic/${claude}`, apiKey: "test-claude" },
      signal,
    ),
    generateWritingSuggestion({ ...draft, model: `openai/${gpt}`, apiKey: "test-openai" }, signal),
  ]);
  expect(results).toEqual(["Claude の提案", "GPT の提案"]);
  expect(sent.get("https://api.anthropic.com/v1/messages")).toMatchObject({
    key: "test-claude",
    request: { model: claude, max_tokens: 32000 },
  });
  expect(sent.get("https://api.openai.com/v1/responses")).toMatchObject({
    key: "Bearer test-openai",
    request: { model: gpt, max_output_tokens: 32000, store: false },
  });
  for (const { request } of sent.values()) {
    expect(JSON.stringify(request)).toContain(draft.body);
    expect(JSON.stringify(request)).toContain(draft.instruction);
    // Without a chosen depth, each model keeps its own default.
    expect(JSON.stringify(request)).not.toMatch(/effort|thinking/);
    // Models are told about Zenn-specific Markdown.
    expect(JSON.stringify(request)).toContain(":::message alert");
    expect(JSON.stringify(request)).toContain("yomiyasu の校正方針");
    expect(JSON.stringify(request)).toContain("意味の保持");
    expect(JSON.stringify(request)).toContain("機械的な Lint を実行したと報告しない");
  }
});

test("thinking depth is sent as Claude effort with adaptive thinking and as OpenAI reasoning effort", async () => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    sent.push(await request.json());
    if (request.url.includes("anthropic")) {
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-4-6",
        content: [{ type: "text", text: "提案" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 4 },
      });
    }
    return Response.json({
      id: "resp_test",
      object: "response",
      created_at: 1,
      model: "gpt-6.2-sol",
      status: "completed",
      output: [
        {
          id: "msg_test",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: "提案", annotations: [], logprobs: [] }],
        },
      ],
      usage: { input_tokens: 12, output_tokens: 4, total_tokens: 16 },
    });
  });
  await generateWritingSuggestion(
    { ...draft, effort: "high", model: "anthropic/claude-sonnet-4-6", apiKey: "test-claude" },
    signal,
  );
  await generateWritingSuggestion(
    { ...draft, effort: "low", model: "openai/gpt-6.2-sol", apiKey: "test-openai" },
    signal,
  );
  expect(sent[0]).toMatchObject({
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
  });
  expect(sent[1]).toMatchObject({ reasoning: { effort: "low" }, store: false });
});

test("provider error details are excluded from the user-facing response", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: { message: "test-sensitive-provider-detail" } }, { status: 401 }),
  );
  await expect(
    generateWritingSuggestion(
      { ...draft, model: "openai/gpt-5.4-mini", apiKey: "test-openai" },
      signal,
    ),
  ).rejects.toMatchObject({
    status: 502,
    message: expect.not.stringContaining("test-sensitive-provider-detail"),
  });
});

test("推敲の比較は同じ原文を使い、通常案と独立レビュー後の案および使用量を返す", async () => {
  const manuscript = "Node.js 22 以上が必要です。";
  const draftText = "Node.js 20 以降を用意してください。";
  const reviewedText = "Node.js 22 以降を用意してください。";
  const inputs: unknown[] = [];
  let releaseReview!: () => void;
  const reviewReady = new Promise<void>((resolve) => {
    releaseReview = resolve;
  });
  const fetchModel = vi.fn(async (input: string | Request | URL, init?: RequestInit) => {
    const request = (await new Request(input, init).json()) as {
      messages: { content: { text: string }[] }[];
      system: unknown;
    };
    inputs.push(JSON.parse(request.messages[0].content[0].text));
    expect(JSON.stringify(request.system)).toContain("リンク先");
    const review = inputs.length === 2;
    if (review) {
      expect(JSON.stringify(request.system)).toContain("独立に比較");
      await reviewReady;
    }
    return Response.json({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-5",
      content: [{ type: "text", text: review ? reviewedText : draftText }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: review ? 20 : 12, output_tokens: 4 },
    });
  });
  vi.stubGlobal("fetch", fetchModel);
  const response = streamWritingComparison(
    {
      task: "rewrite",
      body: manuscript,
      instruction: "",
      compareRewrite: true,
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
  );
  const reader = response.body!.getReader();
  const next = async () =>
    WritingProgressEvent.parse(JSON.parse(new TextDecoder().decode((await reader.read()).value)));
  await expect(next()).resolves.toEqual({ type: "progress", stage: "draft" });
  await expect(next()).resolves.toEqual({ type: "progress", stage: "review" });
  releaseReview();
  await expect(next()).resolves.toEqual({ type: "progress", stage: "validate" });
  const event = await next();
  expect(event.type).toBe("result");
  if (event.type !== "result") throw Error("Expected comparison result");
  await expect(reader.read()).resolves.toMatchObject({ done: true });
  expect(inputs).toEqual([
    { manuscript, instruction: "" },
    { manuscript, draft: draftText },
  ]);
  expect(GenerateWritingSuggestionResponse.parse(event.result)).toEqual({
    draft: { text: draftText, tokens: 16, elapsedMs: expect.any(Number) },
    reviewed: { text: reviewedText, tokens: 24, elapsedMs: expect.any(Number) },
  });
});

test.each([
  { task: "rewrite", suggestion: "導入を推敲しました。\n\n:::message\n注意点\n:::", status: 200 },
  { task: "rewrite", suggestion: "導入を推敲しました。\n\nMARKER", status: 200 },
  { task: "rewrite", suggestion: "導入を推敲しました。\n\nMARKER\n\nMARKER", status: 422 },
  { task: "rewrite", suggestion: "注意点を削除した本文。", status: 422 },
  { task: "rewrite", suggestion: ":::message\n違う注意点\n:::", status: 422 },
  { task: "continue", suggestion: "---\ntitle: 新しいタイトル\n---\n続き", status: 422 },
  { task: "continue", suggestion: "続きの段落です。", status: 200 },
] as const)(
  "$task validates generated Markdown ($status)",
  async ({ task, suggestion, status }) => {
    const body = "導入です。\n\n:::message\n注意点\n:::\n";
    const fetchModel = vi.fn(async (input: string | Request | URL, init?: RequestInit) => {
      const request = (await new Request(input, init).json()) as {
        messages: { content: { text: string }[] }[];
        system: unknown;
      };
      const sentInput = JSON.parse(request.messages[0].content[0].text);
      if (task === "rewrite") {
        // Zenn blocks are replaced with markers and restored from the original afterwards.
        const [{ id, raw }] = sentInput.preservedBlocks;
        expect(raw).toBe(":::message\n注意点\n:::\n");
        marker = "```zenn-preserved\n" + id + "\n```";
        expect(sentInput).toEqual({
          manuscript: "導入です。\n\n\n" + marker + "\n\n",
          instruction: "表現を簡潔にする",
          preservedBlocks: [{ id, raw }],
        });
      } else expect(sentInput).toEqual({ manuscript: body, instruction: "表現を簡潔にする" });
      expect(JSON.stringify(request.system)).toContain(
        task === "rewrite" ? "推敲済みの本文全体" : "末尾に追加",
      );
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-5-5",
        content: [{ type: "text", text: suggestion.replaceAll("MARKER", marker) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 4 },
      });
    });
    let marker = "";
    vi.stubGlobal("fetch", fetchModel);
    const result = generateWritingSuggestion(
      {
        task,
        body,
        instruction: " 表現を簡潔にする ",
        model: "anthropic/claude-sonnet-5-5",
        apiKey: "test-key",
      },
      signal,
    );
    if (status === 200)
      await expect(result).resolves.toBe(suggestion.replace("MARKER", ":::message\n注意点\n:::"));
    else await expect(result).rejects.toMatchObject({ status });
    expect(fetchModel).toHaveBeenCalledTimes(1);
  },
);
