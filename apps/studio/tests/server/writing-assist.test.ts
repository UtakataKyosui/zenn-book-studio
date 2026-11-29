import { afterEach, expect, test, vi } from "vite-plus/test";
import { generateWritingSuggestion } from "../../src/server/generate-writing.ts";
import { GenerateWritingSuggestionResponse } from "../../src/shared/api.zod.ts";
import { WritingProgressEvent } from "../../src/shared/writing-progress.ts";
import { streamWritingSuggestion } from "../../src/server/writing-progress.ts";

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
  const response = streamWritingSuggestion(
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
    draft: { text: draftText, tokens: 16, elapsedMs: expect.any(Number), repairs: 0 },
    reviewed: { text: reviewedText, tokens: 24, elapsedMs: expect.any(Number), repairs: 0 },
  });
});

test.each([
  { task: "rewrite", suggestion: "導入を推敲しました。\n\n:::message\n注意点\n:::", status: 200 },
  { task: "rewrite", suggestion: "導入を推敲しました。\n\nMARKER", status: 200 },
  // A rewrite that loses notation is repaired once, here with the same answer.
  {
    task: "rewrite",
    suggestion: "導入を推敲しました。\n\nMARKER\n\nMARKER",
    status: 422,
    calls: 2,
  },
  { task: "rewrite", suggestion: "注意点を削除した本文。", status: 422, calls: 2 },
  { task: "rewrite", suggestion: ":::message\n違う注意点\n:::", status: 422, calls: 2 },
  { task: "rewrite", suggestion: "---\ntitle: 新しいタイトル\n---\nMARKER", status: 422 },
  { task: "continue", suggestion: "---\ntitle: 新しいタイトル\n---\n続き", status: 422 },
  { task: "continue", suggestion: "続きの段落です。", status: 200 },
] as const)(
  "$task validates generated Markdown ($status)",
  async ({ task, suggestion, status, ...expected }) => {
    const body = "導入です。\n\n:::message\n注意点\n:::\n";
    const fetchModel = vi.fn(async (input: string | Request | URL, init?: RequestInit) => {
      const request = (await new Request(input, init).json()) as {
        messages: { content: { text: string }[] }[];
        system: unknown;
      };
      const sentInput = JSON.parse(request.messages[0].content[0].text);
      if (fetchModel.mock.calls.length > 1) {
        expect(sentInput).toMatchObject({
          rejected: expect.any(String),
          problem: expect.any(String),
        });
      } else if (task === "rewrite") {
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
    expect(fetchModel).toHaveBeenCalledTimes(("calls" in expected && expected.calls) || 1);
  },
);

const claudeReply = (text: string, stop_reason = "end_turn") =>
  Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [{ type: "text", text }],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 12, output_tokens: 4 },
  });

const sentInput = async (input: string | Request | URL, init?: RequestInit) => {
  const request = (await new Request(input, init).json()) as {
    messages: { content: { text: string }[] }[];
  };
  return JSON.parse(request.messages[0].content[0].text) as {
    manuscript: string;
    preservedBlocks?: { id: string; raw: string }[];
  };
};

const rewrite = (body: string) =>
  generateWritingSuggestion(
    {
      task: "rewrite",
      body,
      instruction: "",
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
  );

test("lost Zenn notation is reported with the marked suggestion for a repair", async () => {
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const [{ id }] = (await sentInput(input, init)).preservedBlocks!;
    return claudeReply(
      "導入。\n\n```zenn-preserved\n" + id + "\n```\n\n```zenn-preserved\n" + id + "\n```",
    );
  });
  const error = await rewrite("導入です。\n\n:::message\n注意点\n:::\n").catch((error) => error);
  expect(error).toMatchObject({
    name: "ZennNotationError",
    status: 422,
    reason: "zenn-notation",
    suggestion: expect.stringMatching(/^導入。\n\n```zenn-preserved\nzenn-studio-/),
  });
  // Workflow steps serialize errors, so the reason must be an own property.
  expect(JSON.parse(JSON.stringify(error))).toMatchObject({ status: 422, reason: "zenn-notation" });
});

test("a truncated rewrite is reported as too long, not as lost notation", async () => {
  vi.stubGlobal("fetch", async () => claudeReply("導入。", "max_tokens"));
  await expect(rewrite("導入です。\n\n:::message\n注意点\n:::\n")).rejects.toMatchObject({
    status: 422,
    reason: "length",
    message: expect.stringContaining("長すぎます"),
  });
});

test.each([401, 500])("a provider %i error is not retried", async (status) => {
  const fetchModel = vi.fn(async () => Response.json({ error: { message: "x" } }, { status }));
  vi.stubGlobal("fetch", fetchModel);
  const logged = vi.spyOn(console, "error");
  await expect(rewrite("導入です。")).rejects.toMatchObject({ status: 502 });
  expect(fetchModel).toHaveBeenCalledTimes(1);
  // The manuscript stays out of server logs.
  expect(logged).not.toHaveBeenCalled();
  logged.mockRestore();
});

test("a disconnect aborts the provider request", async () => {
  let sentSignal: AbortSignal | undefined;
  vi.stubGlobal("fetch", (input: string | Request | URL, init?: RequestInit) => {
    sentSignal = new Request(input, init).signal;
    return new Promise((_, reject) =>
      sentSignal!.addEventListener("abort", () => reject(sentSignal!.reason)),
    );
  });
  const disconnected = new AbortController();
  const result = generateWritingSuggestion(
    {
      task: "rewrite",
      body: "導入です。",
      instruction: "",
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    disconnected.signal,
  );
  await vi.waitFor(() => expect(sentSignal).toBeDefined());
  disconnected.abort();
  await expect(result).rejects.toMatchObject({ status: 502 });
  expect(sentSignal!.aborted).toBe(true);
});

test("concurrent rewrites restore their own Zenn blocks", async () => {
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const { manuscript } = await sentInput(input, init);
    // Answer the second request first so the two generations overlap.
    if (manuscript.startsWith("一")) await new Promise((resolve) => setTimeout(resolve, 20));
    return claudeReply(manuscript.replace("です", "でした"));
  });
  const bodies = ["一つ目です。\n\n:::message\n一\n:::\n", "二つ目です。\n\n:::details 二\n:::\n"];
  await expect(Promise.all(bodies.map(rewrite))).resolves.toEqual([
    "一つ目でした。\n\n\n:::message\n一\n:::",
    "二つ目でした。\n\n\n:::details 二\n:::",
  ]);
});

test("a comparison researches links once and shares them and the markers with the review", async () => {
  const pages: string[] = [];
  const inputs: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (input: string | Request | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url !== "https://api.anthropic.com/v1/messages") {
      pages.push(request.url);
      return new Response("<title>Spec</title><p>仕様</p>", {
        headers: { "Content-Type": "text/html" },
      });
    }
    const sent = (await request.json()) as {
      messages: { content: { text: string }[] }[];
      system: unknown;
    };
    expect(JSON.stringify(sent.system)).toContain("linkedPages");
    const payload = JSON.parse(sent.messages[0].content[0].text);
    inputs.push(payload);
    return claudeReply(payload.manuscript.replace("です", "でした"));
  });
  const progress: string[] = [];
  const body = "[仕様](https://spec.example.com/) です。\n\n:::message\n注意\n:::\n";
  const result = await generateWritingSuggestion(
    {
      task: "rewrite",
      body,
      instruction: "",
      compareRewrite: true,
      researchLinks: true,
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
    (stage) => progress.push(stage),
  );
  expect(pages).toEqual(["https://spec.example.com/"]);
  expect(progress).toEqual(["research", "draft", "review", "validate"]);
  const [draftInput, reviewInput] = inputs;
  expect(reviewInput).toEqual({
    manuscript: draftInput.manuscript,
    draft: (draftInput.manuscript as string).replace("です", "でした").trim(),
    preservedBlocks: draftInput.preservedBlocks,
    linkedPages: [{ url: "https://spec.example.com/", title: "Spec", excerpt: "仕様" }],
  });
  expect(result).toMatchObject({
    draft: { text: "[仕様](https://spec.example.com/) でした。\n\n\n:::message\n注意\n:::" },
  });
});

const notationBody = "導入です。\n\n:::message\n注意点\n:::\n";
const markerOf = (id: string) => "```zenn-preserved\n" + id + "\n```";

type SentRequest = {
  system: unknown;
  payload: Record<string, unknown> & { preservedBlocks?: { id: string }[] };
};

/** Stubs Claude with one reply per call, built from the markers it was sent. */
function scriptedClaude(...replies: ((marker: string, sent: SentRequest) => string | Error)[]) {
  const sent: SentRequest[] = [];
  const fetchModel = vi.fn(async (input: string | Request | URL, init?: RequestInit) => {
    const request = (await new Request(input, init).json()) as {
      messages: { content: { text: string }[] }[];
      system: unknown;
    };
    const payload = JSON.parse(request.messages[0].content[0].text) as SentRequest["payload"];
    sent.push({ system: request.system, payload });
    const reply = replies[sent.length - 1](markerOf(payload.preservedBlocks?.[0]?.id ?? ""), {
      system: request.system,
      payload,
    });
    if (reply instanceof Error) throw reply;
    return claudeReply(reply);
  });
  vi.stubGlobal("fetch", fetchModel);
  return { sent, fetchModel };
}

const rewriteWith = (
  options: { compareRewrite?: boolean; body?: string },
  progress: string[] = [],
) =>
  generateWritingSuggestion(
    {
      task: "rewrite",
      body: options.body ?? notationBody,
      instruction: "",
      compareRewrite: options.compareRewrite,
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
    (stage) => progress.push(stage),
  );

test("a rewrite that loses Zenn notation is repaired once with the reason and the failed draft", async () => {
  const doubled = (marker: string) => "推敲した導入。\n\n" + marker + "\n\n" + marker;
  const { sent } = scriptedClaude(doubled, (marker) => "推敲した導入。\n\n" + marker);
  const progress: string[] = [];
  await expect(rewriteWith({}, progress)).resolves.toBe(
    "推敲した導入。\n\n:::message\n注意点\n:::",
  );
  expect(progress).toEqual(["draft", "validate", "repair"]);
  const [draft, repair] = sent;
  const [{ id }] = draft.payload.preservedBlocks!;
  expect(repair.payload).toEqual({
    ...draft.payload,
    rejected: doubled(markerOf(id)),
    problem: `目印 ${id} が2回出てきます。`,
  });
  expect(JSON.stringify(repair.system)).toContain("rejected は前回の回答");
  expect(JSON.stringify(draft.system)).not.toContain("rejected");
});

test("a repair that fails again is rejected without a second repair and without logging", async () => {
  const lost = () => "注意点を削除した本文。";
  const { sent, fetchModel } = scriptedClaude(lost, lost);
  const logged = vi.spyOn(console, "error");
  const progress: string[] = [];
  await expect(rewriteWith({}, progress)).rejects.toMatchObject({
    name: "ZennNotationError",
    status: 422,
    suggestion: "注意点を削除した本文。",
  });
  expect(fetchModel).toHaveBeenCalledTimes(2);
  expect(sent[1].payload.problem).toMatch(/がありません/);
  expect(progress).toEqual(["draft", "validate", "repair"]);
  expect(logged).not.toHaveBeenCalled();
  logged.mockRestore();
});

test("a comparison repairs the draft before the review sees it", async () => {
  const { sent } = scriptedClaude(
    () => "目印のない案。",
    (marker) => "修正した案。\n\n" + marker,
    (marker) => "レビュー済みの案。\n\n" + marker,
  );
  const progress: string[] = [];
  const result = await rewriteWith({ compareRewrite: true }, progress);
  expect(progress).toEqual(["draft", "repair", "review", "validate"]);
  const marker = markerOf(sent[0].payload.preservedBlocks![0].id);
  expect(sent[2].payload.draft).toBe("修正した案。\n\n" + marker);
  expect(result).toEqual({
    draft: {
      text: "修正した案。\n\n:::message\n注意点\n:::",
      elapsedMs: expect.any(Number),
      tokens: 32,
      repairs: 1,
    },
    reviewed: {
      text: "レビュー済みの案。\n\n:::message\n注意点\n:::",
      elapsedMs: expect.any(Number),
      tokens: 16,
      repairs: 0,
    },
  });
});

test("a comparison repairs the reviewed suggestion after validating it", async () => {
  const { sent } = scriptedClaude(
    (marker) => "推敲した案。\n\n" + marker,
    () => "目印を消したレビュー。",
    (marker) => "レビューを修正した案。\n\n" + marker,
  );
  const progress: string[] = [];
  const result = await rewriteWith({ compareRewrite: true }, progress);
  expect(progress).toEqual(["draft", "review", "validate", "repair"]);
  expect(sent[2].payload).toMatchObject({
    draft: sent[1].payload.draft,
    rejected: "目印を消したレビュー。",
  });
  expect(JSON.stringify(sent[2].system)).toContain("独立に比較");
  expect(result).toMatchObject({
    draft: { repairs: 0 },
    reviewed: { text: "レビューを修正した案。\n\n:::message\n注意点\n:::", repairs: 1 },
  });
});

test("a network failure is retried once, a provider answer is not", async () => {
  const { fetchModel } = scriptedClaude(
    () => new TypeError("fetch failed"),
    () => "推敲した本文です。",
  );
  const progress: string[] = [];
  await expect(rewriteWith({ body: "本文です。" }, progress)).resolves.toBe("推敲した本文です。");
  expect(fetchModel).toHaveBeenCalledTimes(2);
  expect(progress).toEqual(["draft", "validate"]);

  const failing = scriptedClaude(
    () => new TypeError("fetch failed"),
    () => new TypeError("fetch failed"),
  );
  await expect(rewriteWith({ body: "本文です。" })).rejects.toMatchObject({ status: 502 });
  expect(failing.fetchModel).toHaveBeenCalledTimes(2);

  for (const status of [401, 403]) {
    const denied = vi.fn(async () => Response.json({ error: { message: "x" } }, { status }));
    vi.stubGlobal("fetch", denied);
    await expect(rewriteWith({ compareRewrite: true })).rejects.toMatchObject({ status: 502 });
    expect(denied).toHaveBeenCalledTimes(1);
  }
});

test("a plain rewrite streams its progress and ends with the text", async () => {
  scriptedClaude(
    () => "目印のない案。",
    (marker) => "修正した案。\n\n" + marker,
  );
  const response = streamWritingSuggestion(
    {
      task: "rewrite",
      body: notationBody,
      instruction: "",
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
  );
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => WritingProgressEvent.parse(JSON.parse(line)));
  expect(events).toEqual([
    { type: "progress", stage: "draft" },
    { type: "progress", stage: "validate" },
    { type: "progress", stage: "repair" },
    { type: "result", result: "修正した案。\n\n:::message\n注意点\n:::" },
  ]);
});
