/** Characters that wrap the selected text when typed over a selection. */
export const wrapMarks = ["*", "`"] as const;

export type WrapMark = (typeof wrapMarks)[number];

interface WrapKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}

/**
 * The mark a key press types, or null when it must be left alone. The character is read from `key`
 * rather than `shiftKey`, because `*` and `` ` `` need Shift on some layouts and not on others.
 */
export function wrapMarkFor(event: WrapKey): WrapMark | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  // While an IME is converting, the key belongs to the composition.
  if (event.isComposing || event.keyCode === 229) return null;
  return wrapMarks.find((mark) => mark === event.key) ?? null;
}

export interface Wrapped {
  /** Replaces the selection. */
  text: string;
  /** The wrapped text, relative to the start of the replaced range. */
  selectStart: number;
  selectEnd: number;
}

/** Puts `mark` on both sides of `selected`, keeping `selected` itself selected. */
export function wrapSelection(selected: string, mark: WrapMark): Wrapped {
  return {
    text: `${mark}${selected}${mark}`,
    selectStart: mark.length,
    selectEnd: mark.length + selected.length,
  };
}

/**
 * Wraps the selection of a textarea. Typing through `insertText` keeps the browser's undo history
 * and fires `input`, so a controlled textarea sees the change. Returns false when nothing is
 * selected, so the key types normally.
 */
export function wrapTextareaSelection(area: HTMLTextAreaElement, mark: WrapMark): boolean {
  const { selectionStart: start, selectionEnd: end } = area;
  if (start === end) return false;
  const wrapped = wrapSelection(area.value.slice(start, end), mark);
  area.focus();
  if (!document.execCommand("insertText", false, wrapped.text)) {
    area.setRangeText(wrapped.text, start, end, "end");
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }
  area.setSelectionRange(start + wrapped.selectStart, start + wrapped.selectEnd);
  return true;
}
