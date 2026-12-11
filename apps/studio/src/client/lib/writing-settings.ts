import { formatNotationRules, parseNotationRules, type NotationRule } from "./unify-notation";

const wrapTermsKey = "zenn-studio:wrap-terms";
const notationKey = "zenn-studio:notation-rules";
const autofixKey = "zenn-studio:autofix-on-save";
const saveCheckKey = "zenn-studio:save-check";
const aiOnSaveKey = "zenn-studio:ai-check-on-save";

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
    const value: unknown = JSON.parse(localStorage.getItem(wrapTermsKey) ?? "[]");
    return Array.isArray(value)
      ? parseTerms(value.filter((term) => typeof term === "string").join("\n"))
      : [];
  } catch {
    return [];
  }
}

export function setWrapTerms(terms: string[]) {
  try {
    if (terms.length === 0) localStorage.removeItem(wrapTermsKey);
    else localStorage.setItem(wrapTermsKey, JSON.stringify(terms));
  } catch {
    /* Private windows may refuse storage; the setting then lasts until the page is closed. */
  }
}

/** Spelling rules the writer asked to apply every time they save. */
export function notationRules(): NotationRule[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(notationKey) ?? "[]");
    return Array.isArray(value)
      ? parseNotationRules(value.filter((line) => typeof line === "string").join("\n"))
      : [];
  } catch {
    return [];
  }
}

export function setNotationRules(rules: NotationRule[]) {
  try {
    if (rules.length === 0) localStorage.removeItem(notationKey);
    else localStorage.setItem(notationKey, JSON.stringify(formatNotationRules(rules).split("\n")));
  } catch {
    /* See setWrapTerms. */
  }
}

/** Whether saving also applies the fixes Lint can make. On unless the writer turned it off. */
export function autofixOnSave() {
  try {
    return localStorage.getItem(autofixKey) !== "0";
  } catch {
    return true;
  }
}

export function setAutofixOnSave(value: boolean) {
  try {
    if (value) localStorage.removeItem(autofixKey);
    else localStorage.setItem(autofixKey, "0");
  } catch {
    /* See setWrapTerms. */
  }
}

/** Whether the writer asked for the AI review every time they save. Off unless they chose it. */
export function aiCheckOnSave() {
  try {
    return localStorage.getItem(aiOnSaveKey) === "1";
  } catch {
    return false;
  }
}

export function setAiCheckOnSave(value: boolean) {
  try {
    if (value) localStorage.setItem(aiOnSaveKey, "1");
    else localStorage.removeItem(aiOnSaveKey);
  } catch {
    /* See setWrapTerms. */
  }
}

/** Whether saving a changed manuscript opens the pre-save check. On unless the writer hid it. */
export function saveCheckOnSave() {
  try {
    return localStorage.getItem(saveCheckKey) !== "0";
  } catch {
    return true;
  }
}

export function setSaveCheckOnSave(value: boolean) {
  try {
    if (value) localStorage.removeItem(saveCheckKey);
    else localStorage.setItem(saveCheckKey, "0");
  } catch {
    /* See setWrapTerms. */
  }
}
