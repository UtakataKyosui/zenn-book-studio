import { beforeEach, expect, test } from "vite-plus/test";
import {
  applyUserSettings,
  collectUserSettings,
  hasCustomSettings,
  onWritingSettingsChange,
  setAiCheckOnSave,
  setPreviewLayout,
  setWritingModel,
  writingModel,
} from "../../src/client/lib/writing-settings.ts";

beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  } as Storage;
  onWritingSettingsChange(null);
});

test("何も設定していないブラウザは初期値で、サーバーに送るものがない", () => {
  expect(collectUserSettings()).toEqual({
    wrapTerms: [],
    notationRules: [],
    autofixOnSave: true,
    saveCheckOnSave: true,
    aiCheckOnSave: false,
    previewLayout: "modal",
  });
  expect(hasCustomSettings()).toBe(false);
});

test("サーバーの設定を取り込むと、そのまま読み出せ、変更の通知は出ない", () => {
  let notified = 0;
  onWritingSettingsChange(() => notified++);
  const settings = {
    wrapTerms: ["Agentic Coding", "MCP"],
    notationRules: ["サーバ → サーバー"],
    autofixOnSave: false,
    saveCheckOnSave: false,
    aiCheckOnSave: true,
    previewLayout: "side" as const,
  };
  applyUserSettings(settings);
  expect(collectUserSettings()).toEqual(settings);
  expect(hasCustomSettings()).toBe(true);
  expect(notified).toBe(0);
});

test("プレビューの配置だけが違っても、サーバーに送るものがあると数える", () => {
  expect(hasCustomSettings()).toBe(false);
  setPreviewLayout("side");
  expect(hasCustomSettings()).toBe(true);
});

test("配置のない保存値を取り込んでも、ブラウザの配置は変わらない", () => {
  setPreviewLayout("side");
  const { previewLayout: _omitted, ...old } = { ...collectUserSettings() };
  applyUserSettings(old);
  expect(collectUserSettings().previewLayout).toBe("side");
});

test("AIの既定モデルも保存対象で、保存値がなければブラウザの選択が残る", () => {
  expect(collectUserSettings()).not.toHaveProperty("writingModel");
  setWritingModel("openai/gpt-6.2-sol");
  expect(collectUserSettings().writingModel).toBe("openai/gpt-6.2-sol");
  expect(hasCustomSettings()).toBe(true);
  applyUserSettings({ ...collectUserSettings(), writingModel: "anthropic/claude-opus-5-5" });
  expect(writingModel()).toBe("anthropic/claude-opus-5-5");
  applyUserSettings({ ...collectUserSettings(), writingModel: "retired/unknown-model" });
  expect(writingModel()).toBe("anthropic/claude-opus-5-5");
  const { writingModel: _omitted, ...old } = { ...collectUserSettings() };
  applyUserSettings(old);
  expect(writingModel()).toBe("anthropic/claude-opus-5-5");
});

test("画面での変更は通知され、取り込みのあとでも通知が止まったままにならない", () => {
  let notified = 0;
  onWritingSettingsChange(() => notified++);
  applyUserSettings(collectUserSettings());
  setAiCheckOnSave(true);
  expect(notified).toBe(1);
});
