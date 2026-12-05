import {
  protectMarkdown,
  restoreMarkdown,
  splitManuscript,
  type ProtectedBlock,
} from "@utakatakyosui/zenn-manuscript";

export interface MarkdownEditor {
  getValue(): string;
  setValue(markdown: string): void;
}

export type EditMode = "visual" | "source";

/**
 * Tracks one manuscript while it moves between the WYSIWYG editor and the source textarea.
 * The WYSIWYG editor normalizes Markdown, so an untouched body is always written back from the
 * original text instead of the editor's output.
 */
export class ManuscriptSession {
  mode: EditMode = "source";
  metadata = "";
  private source: string;
  private blocks: ProtectedBlock[] = [];
  private visualBody = "";
  private visualSource = "";
  private editor: MarkdownEditor | null = null;

  readonly id: string;
  original: string | null;

  constructor(id: string, original: string | null, source = original ?? "") {
    this.id = id;
    this.original = original;
    this.source = source;
  }

  /** Records text that is now stored on disk. */
  markSaved(text: string) {
    this.original = text;
  }

  get markdown() {
    return this.id.endsWith(".md");
  }

  /** The Zenn blocks the WYSIWYG editor shows as markers. */
  get preservedBlocks(): readonly ProtectedBlock[] {
    return this.mode === "visual" ? this.blocks : [];
  }

  /** Current manuscript text, including edits still inside the WYSIWYG editor. */
  current(): string {
    if (this.mode !== "visual" || !this.editor) return this.source;
    const value = this.editor.getValue();
    const body =
      value === this.visualBody
        ? splitManuscript(this.visualSource).body
        : restoreMarkdown(value, this.blocks);
    return this.metadata + body;
  }

  /** Replaces the text while in source mode. */
  setSource(source: string) {
    if (this.mode !== "source") throw Error("Markdownモードでのみ本文を直接設定できます");
    this.source = source;
  }

  get currentMetadata() {
    return this.mode === "visual" ? this.metadata : splitManuscript(this.source).metadata;
  }

  updateMetadata(update: (metadata: string) => string) {
    const metadata = update(this.currentMetadata);
    if (this.mode === "visual") this.metadata = metadata;
    else this.source = metadata + splitManuscript(this.source).body;
  }

  /** Switches modes; returns the mode actually used (non-Markdown files stay in source mode). */
  show(mode: EditMode, editor: MarkdownEditor | null): EditMode {
    this.source = this.current();
    this.mode = mode === "visual" && this.markdown && editor ? "visual" : "source";
    this.editor = this.mode === "visual" ? editor : null;
    if (this.editor) {
      this.visualSource = this.source;
      const parts = splitManuscript(this.source);
      this.metadata = parts.metadata;
      const document = protectMarkdown(parts.body);
      this.blocks = document.blocks;
      this.editor.setValue(document.markdown);
      this.visualBody = this.editor.getValue();
    }
    return this.mode;
  }

  dirty(): boolean {
    return this.original === null || this.current() !== this.original;
  }
}
