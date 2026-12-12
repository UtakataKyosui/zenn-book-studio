import { GenerateWritingSuggestionBody } from "../../shared/api.zod";
import type { UserSettings } from "../../shared/user-settings";
import { formatNotationRules, parseNotationRules, type NotationRule } from "./unify-notation";

/**
 * Called after each setter below has written to the browser. The online app uses it to send the
 * settings to the server; the local CLI leaves it unset, so nothing leaves the browser there.
 */
let onChange: (() => void) | null = null;
let applying = false;
export function onWritingSettingsChange(listener: (() => void) | null) {
  onChange = listener;
}
const notify = () => {
  if (!applying) onChange?.();
};

const wrapTermsKey = "zenn-studio:wrap-terms";
const notationKey = "zenn-studio:notation-rules";
const autofixKey = "zenn-studio:autofix-on-save";
const saveCheckKey = "zenn-studio:save-check";
const aiOnSaveKey = "zenn-studio:ai-check-on-save";
const previewLayoutKey = "zenn-studio.preview-layout";
const writingModelKey = "zenn-studio:writing-model";

// Only the local CLI keeps using the unowned, pre-account keys. They must never seed a GitHub account.
export type SettingsOwner = "local" | "guest" | `legacy:${string}` | number;
let owner: SettingsOwner = "local";

export function setSettingsOwner(next: SettingsOwner) {
  owner = next;
}

export function settingsOwner() {
  return owner;
}

function storageKey(key: string) {
  return owner === "local" ? key : `${key}:${owner}`;
}

/** A term is one line of text that can sit between backticks as it is. */
export function parseTerms(text: string): string[] {
  const terms = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.includes("`"));
  return [...new Set(terms)];
}

/** Terms the writer asked to wrap in backticks every time they save. */
export function wrapTerms(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(wrapTermsKey)) ?? "[]");
    return Array.isArray(value)
      ? parseTerms(value.filter((term) => typeof term === "string").join("\n"))
      : [];
  } catch {
    return [];
  }
}

export function setWrapTerms(terms: string[]) {
  try {
    if (terms.length === 0) localStorage.removeItem(storageKey(wrapTermsKey));
    else localStorage.setItem(storageKey(wrapTermsKey), JSON.stringify(terms));
  } catch {
    /* Private windows may refuse storage; the setting then lasts until the page is closed. */
  }
  notify();
}

/** Spelling rules the writer asked to apply every time they save. */
export function notationRules(): NotationRule[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(notationKey)) ?? "[]");
    return Array.isArray(value)
      ? parseNotationRules(value.filter((line) => typeof line === "string").join("\n"))
      : [];
  } catch {
    return [];
  }
}

export function setNotationRules(rules: NotationRule[]) {
  try {
    if (rules.length === 0) localStorage.removeItem(storageKey(notationKey));
    else
      localStorage.setItem(
        storageKey(notationKey),
        JSON.stringify(formatNotationRules(rules).split("\n")),
      );
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

/** Whether saving also applies the fixes Lint can make. On unless the writer turned it off. */
export function autofixOnSave() {
  try {
    return localStorage.getItem(storageKey(autofixKey)) !== "0";
  } catch {
    return true;
  }
}

export function setAutofixOnSave(value: boolean) {
  try {
    if (value) localStorage.removeItem(storageKey(autofixKey));
    else localStorage.setItem(storageKey(autofixKey), "0");
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

/** Whether the writer asked for the AI review every time they save. Off unless they chose it. */
export function aiCheckOnSave() {
  try {
    return localStorage.getItem(storageKey(aiOnSaveKey)) === "1";
  } catch {
    return false;
  }
}

export function setAiCheckOnSave(value: boolean) {
  try {
    if (value) localStorage.setItem(storageKey(aiOnSaveKey), "1");
    else localStorage.removeItem(storageKey(aiOnSaveKey));
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

/** Whether saving a changed manuscript opens the pre-save check. On unless the writer hid it. */
export function saveCheckOnSave() {
  try {
    return localStorage.getItem(storageKey(saveCheckKey)) !== "0";
  } catch {
    return true;
  }
}

export function setSaveCheckOnSave(value: boolean) {
  try {
    if (value) localStorage.removeItem(storageKey(saveCheckKey));
    else localStorage.setItem(storageKey(saveCheckKey), "0");
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

export type PreviewLayout = NonNullable<UserSettings["previewLayout"]>;

/** How the preview opens on a wide screen. A modal unless the writer chose the side. */
export function previewLayout(): PreviewLayout {
  try {
    return localStorage.getItem(storageKey(previewLayoutKey)) === "side" ? "side" : "modal";
  } catch {
    return "modal";
  }
}

export function setPreviewLayout(value: PreviewLayout) {
  try {
    if (value === "side") localStorage.setItem(storageKey(previewLayoutKey), "side");
    else localStorage.removeItem(storageKey(previewLayoutKey));
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

/** The AI model the writer chose last time. The caller checks that it is still offered. */
export function writingModel(): string | null {
  try {
    return localStorage.getItem(storageKey(writingModelKey));
  } catch {
    return null;
  }
}

export function setWritingModel(value: string) {
  try {
    localStorage.setItem(storageKey(writingModelKey), value);
  } catch {
    /* See setWrapTerms. */
  }
  notify();
}

/** Every setting the server keeps for the signed-in user, as the browser holds it now. */
export function collectUserSettings(): UserSettings {
  const rules = notationRules();
  const model = writingModel();
  return {
    wrapTerms: wrapTerms(),
    notationRules: rules.length ? formatNotationRules(rules).split("\n") : [],
    autofixOnSave: autofixOnSave(),
    saveCheckOnSave: saveCheckOnSave(),
    aiCheckOnSave: aiCheckOnSave(),
    previewLayout: previewLayout(),
    ...(model ? { writingModel: model } : {}),
  };
}

/** Writes the server's settings to the browser without sending them back. */
export function applyUserSettings(settings: UserSettings) {
  applying = true;
  try {
    setWrapTerms(parseTerms(settings.wrapTerms.join("\n")));
    setNotationRules(parseNotationRules(settings.notationRules.join("\n")));
    setAutofixOnSave(settings.autofixOnSave);
    setSaveCheckOnSave(settings.saveCheckOnSave);
    setAiCheckOnSave(settings.aiCheckOnSave);
    // Entries saved before the layout was added have none; the browser's choice stays.
    if (settings.previewLayout) setPreviewLayout(settings.previewLayout);
    // An id this build no longer offers is ignored, so the browser's own choice survives.
    if (
      settings.writingModel &&
      GenerateWritingSuggestionBody.shape.model.safeParse(settings.writingModel).success
    ) {
      setWritingModel(settings.writingModel);
    }
  } finally {
    applying = false;
  }
}

/** Whether the browser holds anything but the defaults. */
export function hasCustomSettings() {
  const now = collectUserSettings();
  return (
    now.wrapTerms.length > 0 ||
    now.notationRules.length > 0 ||
    !now.autofixOnSave ||
    !now.saveCheckOnSave ||
    now.aiCheckOnSave ||
    now.previewLayout !== "modal" ||
    now.writingModel !== undefined
  );
}
