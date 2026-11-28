import { useEffect, useRef } from "react";
import Vditor from "vditor";
import "vditor/dist/index.css";

interface Props {
  disabled: boolean;
  onReady: (editor: Vditor | null, error?: string) => void;
}

/** Vditor WYSIWYG editor. Lute and locale files are served locally from /vendor/vditor. */
export function VditorEditor({ disabled, onReady }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<Vditor | null>(null);
  const latest = useRef({ onReady, disabled });
  latest.current = { onReady, disabled };

  useEffect(() => {
    let disposed = false;
    let editor: Vditor | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // Vditor.destroy() also removes global listeners, so a StrictMode re-mount must not leave
    // two instances alive: creation is deferred and cancelled by the first cleanup.
    const start = setTimeout(() => {
      timeout = setTimeout(
        () =>
          latest.current.onReady(
            null,
            "エディタの読み込みに失敗しました。Markdownモードを使用します。",
          ),
        15000,
      );
      editor = new Vditor(host.current!, {
        cdn: "/vendor/vditor",
        lang: "ja_JP",
        mode: "wysiwyg",
        height: 560,
        cache: { enable: false },
        counter: { enable: true },
        toolbar: [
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
        ],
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

  return <div ref={host} />;
}
