import { afterEach, expect, test, vi } from "vite-plus/test";
import { generateWritingSuggestion } from "../../src/server/generate-writing.ts";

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
    request: { model: claude, max_tokens: 8192 },
  });
  expect(sent.get("https://api.openai.com/v1/responses")).toMatchObject({
    key: "Bearer test-openai",
    request: { model: gpt, max_output_tokens: 8192, store: false },
  });
  for (const { request } of sent.values()) {
    expect(JSON.stringify(request)).toContain(draft.body);
    expect(JSON.stringify(request)).toContain(draft.instruction);
  }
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
