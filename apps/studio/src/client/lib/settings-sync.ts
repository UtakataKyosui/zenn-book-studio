import { api } from "./api";
import {
  applyUserSettings,
  collectUserSettings,
  hasCustomSettings,
  onWritingSettingsChange,
  settingsOwner,
} from "./writing-settings";

/**
 * KV accepts one write per second to a key, so changes are sent together after a short pause.
 * The browser keeps its own copy, which the editor reads synchronously; the server's copy is what
 * lets another browser start with the same settings.
 */
const pause = 1500;

let timer: ReturnType<typeof setTimeout> | undefined;
let sending: Promise<void> = Promise.resolve();

/** Sends the browser's settings now. A failure rejects with a message for the writer. */
export async function pushSettings() {
  const userId = settingsOwner();
  if (typeof userId !== "number") throw Error("設定を同期するには再ログインしてください");
  clearTimeout(timer);
  timer = undefined;
  // One request at a time, so a late reply never overwrites a newer one.
  const settings = collectUserSettings();
  sending = sending
    .catch(() => {})
    .then(() => {
      if (settingsOwner() === userId) return api.updateUserSettings(userId, settings);
    });
  return sending;
}

/**
 * Starts sending every change to the server. Returns what stops it.
 * Ignore delayed work if a different account is active by the time it starts.
 */
export function startSettingsSync(userId: number) {
  onWritingSettingsChange(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (settingsOwner() !== userId) return;
      pushSettings().catch((error: unknown) => {
        console.warn("設定をサーバーに保存できませんでした", error);
      });
    }, pause);
  });
  return () => {
    onWritingSettingsChange(null);
    clearTimeout(timer);
    timer = undefined;
  };
}

/** Only this account's browser copy may seed its empty server settings. */
export async function pullSettings(userId: number) {
  const { settings } = await api.userSettings(userId);
  if (settingsOwner() !== userId) throw Error("設定の同期中にアカウントが変わりました");
  if (settings) applyUserSettings(settings);
  else if (hasCustomSettings()) await pushSettings();
}
