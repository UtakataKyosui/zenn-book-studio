import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  clefJudge,
  judgeFromEnv,
  judgeModel,
  workersAiBinding,
  workersAiRest,
  type WorkersAiRun,
} from "../../src/server/writing-judge.ts";

const signal = new AbortController().signal;
const input = { manuscript: "原稿", draft: "推敲案" };

const answering =
  (answers: unknown): WorkersAiRun =>
  async () => ({ model: "clef-flash", answers });

afterEach(() => vi.unstubAllGlobals());

test("Clef-flash gets the manuscript and the draft as its state", async () => {
  const run = vi.fn(answering({}));
  await clefJudge(run)(input, signal);
  expect(run).toHaveBeenCalledWith(
    judgeModel,
    expect.objectContaining({ model: "clef-flash", state: input }),
    signal,
  );
  const [, sent] = run.mock.calls[0];
  expect(Object.values((sent as { questions: object }).questions)).toEqual([
    expect.objectContaining({ type: "noul" }),
    expect.objectContaining({ type: "noul" }),
  ]);
});

test("a draft is let through when both answers are above the threshold", async () => {
  const judge = clefJudge(answering({ meaning_kept: { noul: 0.92 }, no_additions: { noul: 0.3 } }));
  await expect(judge(input, signal)).resolves.toBeUndefined();
});

test("each answer below the threshold is reported as a problem", async () => {
  const judge = clefJudge(answering({ meaning_kept: { noul: 0.1 }, no_additions: { noul: 0.05 } }));
  const problem = await judge(input, signal);
  expect(problem?.split("\n")).toEqual([
    expect.stringContaining("技術的な内容"),
    expect.stringContaining("書き足された"),
  ]);
});

test.each([
  ["a failed call", async () => Promise.reject(Error("quota"))],
  ["no answers", answering(undefined)],
  ["answers out of range", answering({ meaning_kept: { noul: -1 }, no_additions: { noul: "0" } })],
])("%s lets the draft through", async (_, run: WorkersAiRun) => {
  await expect(clefJudge(run)(input, signal)).resolves.toBeUndefined();
});

test("the REST API is called with the account and the token, and its result is returned", async () => {
  const fetchAi = vi.fn(async () => Response.json({ success: true, result: { answers: {} } }));
  vi.stubGlobal("fetch", fetchAi);
  await expect(
    workersAiRest("account/1", "token")(judgeModel, { state: "x" }, signal),
  ).resolves.toEqual({
    answers: {},
  });
  const [url, init] = fetchAi.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(
    "https://api.cloudflare.com/client/v4/accounts/account%2F1/ai/run/@cf/cloudflare/clef-flash",
  );
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token");
  expect(JSON.parse(init.body as string)).toEqual({ state: "x" });
});

test("a REST error is thrown, so the judge lets the draft through", async () => {
  vi.stubGlobal("fetch", async () => new Response("limit", { status: 429 }));
  await expect(workersAiRest("a", "t")(judgeModel, {}, signal)).rejects.toThrow("429");
});

test("the local judge needs both the account and the token", () => {
  expect(judgeFromEnv({})).toBeUndefined();
  expect(judgeFromEnv({ WORKERS_AI_ACCOUNT_ID: "a" })).toBeUndefined();
  expect(judgeFromEnv({ WORKERS_AI_ACCOUNT_ID: "a", WORKERS_AI_API_TOKEN: "t" })).toBeTypeOf(
    "function",
  );
});

test("the binding stops waiting when the request is aborted", async () => {
  const controller = new AbortController();
  const run = workersAiBinding({ run: () => new Promise(() => {}) });
  const waiting = run(judgeModel, {}, controller.signal);
  controller.abort(Error("disconnected"));
  await expect(waiting).rejects.toThrow("disconnected");
  await expect(run(judgeModel, {}, controller.signal)).rejects.toThrow("disconnected");
});

test("the binding returns the inference result and keeps no abort listener", async () => {
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const run = workersAiBinding({ run: async () => ({ answers: {} }) });
  await expect(run(judgeModel, {}, controller.signal)).resolves.toEqual({ answers: {} });
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
});
