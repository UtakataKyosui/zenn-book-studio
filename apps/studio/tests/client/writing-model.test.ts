import { expect, test } from "vite-plus/test";
import {
  defaultWorkersAiModel,
  defaultWritingModel,
  modelReady,
  resolveWritingModel,
  workersAiUsable,
} from "../../src/client/lib/writing-model.ts";

const none = { anthropic: false, openai: false };
const claudeKey = { anthropic: true, openai: false };
const loggedIn = { ...none, cloudflareLogin: true, workersAi: true };
const loginOffered = { ...none, cloudflareLogin: true, workersAi: false };
const gpt = "openai/gpt-6.2-sol";
const gptOss = "workers-ai/@cf/openai/gpt-oss-20b";

test("Workers AI は、サーバーが資格情報なしで使えると伝えたときだけ使える", () => {
  expect(workersAiUsable(loggedIn)).toBe(true);
  expect(workersAiUsable(loginOffered)).toBe(false);
  expect(workersAiUsable(none)).toBe(false);
  expect(workersAiUsable(undefined)).toBe(false);
});

test("モデルが入力なしで使えるかは、キーの保存か Cloudflare のログインで決まる", () => {
  expect(modelReady(defaultWritingModel, claudeKey)).toBe(true);
  expect(modelReady(defaultWritingModel, none)).toBe(false);
  expect(modelReady(gpt, claudeKey)).toBe(false);
  expect(modelReady(gptOss, loggedIn)).toBe(true);
  expect(modelReady(gptOss, claudeKey)).toBe(false);
  expect(modelReady(defaultWritingModel, undefined)).toBe(false);
  expect(modelReady(gptOss, undefined)).toBe(false);
});

test("最後に選んだモデルが使える状態なら、それで始める", () => {
  expect(resolveWritingModel(gptOss, loggedIn)).toBe(gptOss);
  expect(resolveWritingModel(gpt, { ...claudeKey, openai: true })).toBe(gpt);
  expect(resolveWritingModel(defaultWritingModel, loggedIn)).toBe(defaultWritingModel);
});

test("最後に選んだ Workers AI が使えない環境では、Claude で始める", () => {
  expect(resolveWritingModel(gptOss, loginOffered)).toBe(defaultWritingModel);
  expect(resolveWritingModel(gptOss, claudeKey)).toBe(defaultWritingModel);
  expect(resolveWritingModel(gptOss, undefined)).toBe(defaultWritingModel);
});

test("最後に選んだキー付きのモデルは、キーがなくても選んだままにする", () => {
  expect(resolveWritingModel(gpt, loggedIn)).toBe(gpt);
  expect(modelReady(gpt, loggedIn)).toBe(false);
});

test("選んだことがなければ Claude で始める", () => {
  expect(resolveWritingModel(null, claudeKey)).toBe(defaultWritingModel);
  expect(resolveWritingModel(null, none)).toBe(defaultWritingModel);
  expect(resolveWritingModel(null, undefined)).toBe(defaultWritingModel);
});

test("選んだことがなく、Claude のキーがなく Workers AI が使えるなら Workers AI で始める", () => {
  expect(resolveWritingModel(null, loggedIn)).toBe(defaultWorkersAiModel);
  expect(modelReady(defaultWorkersAiModel, loggedIn)).toBe(true);
});

test("選んだことがなくても、Claude のキーがあれば Claude で始める", () => {
  expect(resolveWritingModel(null, { ...loggedIn, anthropic: true })).toBe(defaultWritingModel);
});
