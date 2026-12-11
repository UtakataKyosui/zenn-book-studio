import { beforeEach, expect, test } from "vite-plus/test";
import {
  applyUserSettings,
  collectUserSettings,
  hasCustomSettings,
  onWritingSettingsChange,
  setAiCheckOnSave,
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
  };
  applyUserSettings(settings);
  expect(collectUserSettings()).toEqual(settings);
  expect(hasCustomSettings()).toBe(true);
  expect(notified).toBe(0);
});

test("画面での変更は通知され、取り込みのあとでも通知が止まったままにならない", () => {
  let notified = 0;
  onWritingSettingsChange(() => notified++);
  applyUserSettings(collectUserSettings());
  setAiCheckOnSave(true);
  expect(notified).toBe(1);
});
