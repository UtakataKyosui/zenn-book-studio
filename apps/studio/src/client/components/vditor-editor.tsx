import { useEffect, useRef } from "react";
import Vditor from "vditor";
import "vditor/dist/index.css";
import { wrapMarkFor, wrapSelection } from "@/lib/selection-wrap";
import { SelectionFormatBubble } from "./selection-format-bubble";

const TOOLBAR = [
  "headings",
  "bold",
  "italic",
  "strike",
  "|",
  "list",
  "ordered-list",
  "check",
  "quote",
  "line",
  "|",
  "code",
  "inline-code",
  "link",
  "table",
  "|",
  "undo",
  "redo",
];

interface Props {
  disabled: boolean;
  onReady: (editor: Vditor | null, error?: string) => void;
  /** Called after each edit, so the page can show whether the manuscript has unsaved changes. */
  onInput?: () => void;
  /** Called when Vditor itself reports an edit, after its undo delay. Toolbar edits arrive only here. */
  onInputReported?: () => void;
  /** Label for a preserved Zenn block, by the marker id the editor shows. */
  describePreserved?: (id: string) => string | undefined;
  /** Opens a preserved block for editing, by its marker id. */
  onEditPreserved?: (id: string) => void;
}

const markerSelector = 'code[class~="language-zenn-preserved"]';

/** Shows each preserved Zenn block as a labelled, read-only chip instead of its marker id. */
function decoratePreserved(root: HTMLElement, describe: Props["describePreserved"]) {
  for (const code of root.querySelectorAll<HTMLElement>(markerSelector)) {
    const block = code.closest<HTMLElement>('[data-type="code-block"]');
    const id = code.textContent?.trim() ?? "";
    const label = describe?.(id);
    if (!block || !label) continue;
    const text = `Zenn 記法・${label}（クリックで Markdown モードで編集）`;
    if (block.dataset.zennPreserved === text) continue;
    block.dataset.zennPreserved = text;
    block.dataset.zennPreservedId = id;
    block.contentEditable = "false";
    block.title = "Markdown モードで編集";
  }
}

const cdn = "/vendor/vditor";
const iconsId = "vditorIconScript";

/**
 * Loads the toolbar icons before Vditor starts. Vditor would request them synchronously, which
 * freezes the page until the answer arrives, but it skips that when a script has this id. When this
 * fails, Vditor makes its own request.
 */
function loadIcons() {
  return new Promise<void>((resolve) => {
    if (document.getElementById(iconsId)) return resolve();
    const script = document.createElement("script");
    script.src = cdn + "/dist/js/icons/ant.js";
    script.addEventListener("load", () => {
      script.id = iconsId;
      resolve();
    });
    script.addEventListener("error", () => {
      script.remove();
      resolve();
    });
    document.head.append(script);
  });
}

/** Vditor WYSIWYG editor. Lute and locale files are served locally from /vendor/vditor. */
export function VditorEditor({
  disabled,
  onReady,
  onInput,
  onInputReported,
  describePreserved,
  onEditPreserved,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<Vditor | null>(null);
  const props = { onReady, disabled, onInput, onInputReported, describePreserved, onEditPreserved };
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const root = host.current!;
    // Vditor rebuilds blocks as it renders, so markers are relabelled after every change.
    const observer = new MutationObserver(() =>
      decoratePreserved(root, latest.current.describePreserved),
    );
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    const open = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Enter") return;
      const block = (event.target as HTMLElement).closest<HTMLElement>("[data-zenn-preserved-id]");
      if (!block) return;
      event.preventDefault();
      latest.current.onEditPreserved?.(block.dataset.zennPreservedId!);
    };
    // Vditor reports input only after its undo delay; the native event shows edits at once.
    const input = () => latest.current.onInput?.();
    // Typing `*` or a backtick over a selection wraps it, as in the source editor. Vditor turns
    // the typed marks into emphasis or code. Capture runs before Vditor's own key handling.
    const wrap = (event: KeyboardEvent) => {
      if (latest.current.disabled) return;
      const mark = wrapMarkFor(event);
      const surface = (event.target as HTMLElement).closest(".vditor-wysiwyg .vditor-reset");
      const selection = document.getSelection();
      if (!mark || !surface || !selection || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      // A selection across several nodes would lose its formatting as plain text.
      if (range.startContainer !== range.endContainer || range.startContainer.nodeType !== 3)
        return;
      event.preventDefault();
      event.stopPropagation();
      document.execCommand("insertText", false, wrapSelection(selection.toString(), mark).text);
    };
    root.addEventListener("keydown", wrap, true);
    root.addEventListener("click", open);
    root.addEventListener("keydown", open);
    root.addEventListener("input", input);
    return () => {
      observer.disconnect();
      root.removeEventListener("keydown", wrap, true);
      root.removeEventListener("click", open);
      root.removeEventListener("keydown", open);
      root.removeEventListener("input", input);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let editor: Vditor | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // Vditor.destroy() also removes global listeners, so a StrictMode re-mount must not leave
    // two instances alive: creation is deferred and cancelled by the first cleanup.
    const start = setTimeout(async () => {
      timeout = setTimeout(
        () =>
          latest.current.onReady(
            null,
            "エディタの読み込みに失敗しました。Markdownモードを使用します。",
          ),
        15000,
      );
      await loadIcons();
      if (disposed) return;
      editor = new Vditor(host.current!, {
        cdn,
        lang: "ja_JP",
        mode: "wysiwyg",
        height: 560,
        cache: { enable: false },
        // Vditor names its counter by type ("text") and rewrites that on every update,
        // so the Japanese name is applied after each count, not just once.
        counter: {
          enable: true,
          type: "text",
          after: () => {
            const counter = host.current?.querySelector(".vditor-counter");
            if (counter && counter.getAttribute("aria-label") !== "文字数") {
              counter.setAttribute("aria-label", "文字数");
            }
            // The counter lives in the toolbar, so its tooltip must open downwards like the
            // toolbar buttons; Vditor's default (upwards) lands outside the editor and is clipped.
            if (counter && !counter.classList.contains("vditor-tooltipped__sw")) {
              counter.className = counter.className.replace(
                /vditor-tooltipped__\w+/,
                "vditor-tooltipped__sw",
              );
            }
          },
        },
        input: () => latest.current.onInputReported?.(),
        toolbar: TOOLBAR.map((name) => (name === "|" ? name : { name, tipPosition: "s" as const })),
        preview: {
          markdown: { codeBlockPreview: false, mathBlockPreview: false },
          hljs: { enable: false },
        },
        after() {
          clearTimeout(timeout);
          if (disposed) {
            editor!.destroy();
            return;
          }
          instance.current = editor!;
          // Vditor names its counter by type ("text"); give the number a Japanese name.
          host.current?.querySelector(".vditor-counter")?.setAttribute("aria-label", "文字数");
          if (latest.current.disabled) editor!.disabled();
          latest.current.onReady(editor!);
        },
      });
    });
    return () => {
      disposed = true;
      clearTimeout(start);
      clearTimeout(timeout);
      if (instance.current) {
        instance.current.destroy();
        instance.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const editor = instance.current;
    if (!editor) return;
    if (disabled) editor.disabled();
    else editor.enable();
  }, [disabled]);

  return (
    <>
      <div ref={host} />
      <SelectionFormatBubble host={host} disabled={disabled} />
    </>
  );
}
