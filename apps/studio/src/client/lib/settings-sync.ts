import { api } from "./api";
import {
  applyUserSettings,
  collectUserSettings,
  hasCustomSettings,
  onWritingSettingsChange,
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
export function pushSettings() {
  clearTimeout(timer);
  timer = undefined;
  // One request at a time, so a late reply never overwrites a newer one.
  sending = sending.catch(() => {}).then(() => api.updateUserSettings(collectUserSettings()));
  return sending;
}

/**
 * Starts sending every change to the server. Returns what stops it.
 * The first sign-in on a server that has nothing yet uploads what this browser already holds.
 */
export function startSettingsSync() {
  onWritingSettingsChange(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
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

/** Brings the server's settings into the browser; uploads the browser's when the server has none. */
export async function pullSettings() {
  const { settings } = await api.userSettings();
  if (settings) applyUserSettings(settings);
  else if (hasCustomSettings()) await pushSettings();
}
