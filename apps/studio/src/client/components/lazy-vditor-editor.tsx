import { useEffect, useRef, useState, type ComponentProps } from "react";
import { loadEditorModule } from "@/lib/editor-module";
import type { VditorEditor } from "./vditor-editor";

type Props = ComponentProps<typeof VditorEditor>;

/**
 * Loads the Vditor chunk on mount and shows a skeleton until it arrives. A failed import is
 * reported through `onReady(null, error)`, the same way as a Vditor start-up failure, so the page
 * falls back to the Markdown mode instead of breaking.
 */
export function LazyVditorEditor(props: Props) {
  const [Editor, setEditor] = useState<typeof VditorEditor | null>(null);
  const onReady = useRef(props.onReady);
  onReady.current = props.onReady;

  useEffect(() => {
    let disposed = false;
    loadEditorModule().then(
      (module) => {
        if (!disposed) setEditor(() => module.VditorEditor);
      },
      () => {
        if (!disposed)
          onReady.current(null, "エディタの読み込みに失敗しました。Markdownモードを使用します。");
      },
    );
    return () => {
      disposed = true;
    };
  }, []);

  if (Editor) return <Editor {...props} />;
  return (
    <div
      className="grid gap-3 p-4"
      role="status"
      aria-busy="true"
      aria-label="エディタを読み込んでいます"
    >
      <div className="skeleton h-8 w-full" />
      <div className="skeleton h-4 w-3/4" />
      <div className="skeleton h-4 w-5/6" />
      <div className="skeleton h-4 w-2/3" />
    </div>
  );
}
