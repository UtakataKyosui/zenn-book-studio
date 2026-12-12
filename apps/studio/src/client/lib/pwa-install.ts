import { useSyncExternalStore } from "react";

/**
 * The browser's install prompt. Chromium-based browsers fire `beforeinstallprompt` once, early,
 * and only when the app can be installed; the event is kept so a button can open the prompt later.
 * Safari on iOS has no such event, so it gets a hint for "Add to Home Screen" instead.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallState =
  /** Already running as an installed app, or the browser offers no way to install. */
  | "unavailable"
  /** The browser can show its install prompt on request. */
  | "promptable"
  /** iOS Safari: installing is done by hand from the Share menu. */
  | "ios-manual";

let deferred: InstallPromptEvent | undefined;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const standalone = () =>
  matchMedia("(display-mode: standalone)").matches ||
  // iOS Safari reports an installed app here instead of in the media query.
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const iosSafari = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  // iPadOS identifies itself as a Mac with a touch screen.
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function installState(): InstallState {
  if (installed || standalone()) return "unavailable";
  if (deferred) return "promptable";
  return iosSafari() ? "ios-manual" : "unavailable";
}

/** Opens the browser's install prompt. Resolves to whether the user accepted it. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  // The event can be used once, whatever the answer.
  deferred = undefined;
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  return outcome === "accepted";
}

/** Starts listening. Call once, before the app renders, so the early event is not missed. */
export function watchInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Hold the prompt back; the settings page offers it.
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = undefined;
    notify();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useInstallState = () =>
  useSyncExternalStore(subscribe, installState, () => "unavailable" as const);
