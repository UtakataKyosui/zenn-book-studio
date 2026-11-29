import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import { StudioMark } from "@/components/studio-mark";
import { Dashboard } from "@/components/dashboard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookPlus,
  Download,
  Eye,
  FilePlus,
  FileText,
  ImagePlus,
  Pencil,
  Printer,
  Save,
  Trash2,
  Settings2,
  Sparkles,
} from "lucide-react";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type Vditor from "vditor";
import { useDialogs } from "@/components/dialogs";
import { FileTree } from "@/components/file-tree";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { VditorEditor } from "@/components/vditor-editor";
import { WritingAssist } from "@/components/writing-assist";
import { SaveCheck } from "@/components/save-check";
import { BookCover } from "@/components/book-cover";
import { loadPreviewModule } from "@/lib/preview-module";
import { ManuscriptCheck } from "@/components/manuscript-check";
import { api, bookOf, defaultPrintSettings, templateFor, type BookPreview } from "@/lib/api";
import { savedLibraryChange } from "@/lib/library-refresh";
import { ManuscriptSession, type EditMode, type MarkdownEditor } from "@/lib/session";

type Preview =
  | { kind: "zenn"; url: string; html?: string; book?: BookPreview; chapter?: number }
  | { kind: "pdf"; url: string; name: string }
  | null;
interface PrintSettings {
  original: string | null;
  baseline: string;
  value: string;
  visible: boolean;
}

const freshPrint = (): PrintSettings => ({
  original: null,
  baseline: defaultPrintSettings,
  value: defaultPrintSettings,
  visible: false,
});

function setManuscriptBase(id: string) {
  const book = bookOf(id);
  document
    .getElementById("manuscript-base")
    ?.setAttribute("href", "/manuscripts/" + (book ? "books/" + book + "/" : "articles/"));
}

export function Studio({ onOpenSettings }: { onOpenSettings?: () => void } = {}) {
  const dialogs = useDialogs();
  const queryClient = useQueryClient();
  const library = useQuery({ queryKey: ["library"], queryFn: api.library });
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const session = useRef<ManuscriptSession | null>(null);
  const print = useRef<PrintSettings>(freshPrint());
  const editor = useRef<(MarkdownEditor & { vditor: Vditor }) | null>(null);
  const sourceArea = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);
  const [editorState, setEditorState] = useState<"loading" | "ready" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<EditMode>("visual");
  const [source, setSource] = useState("");
  const [metadata, setMetadata] = useState("");
  const [status, setStatus] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  const [dashboard, setDashboard] = useState(true);
  const [writing, setWriting] = useState<{ session: ManuscriptSession; source: string } | null>(
    null,
  );
  const [checking, setChecking] = useState<{ session: ManuscriptSession; source: string } | null>(
    null,
  );

  const [savePending, setSavePending] = useState<{
    session: ManuscriptSession;
    source: string;
    afterSave?: () => Promise<void>;
  } | null>(null);

  const doc = session.current;
  const active = doc?.id ?? "";
  const book = bookOf(active);
  const markdown = active.endsWith(".md");
  const lint = library.data?.lint ?? { markdownlint: false, textlint: false };
  const lintAvailable = lint.markdownlint || lint.textlint;

  const dirty = useCallback(() => {
    const s = session.current;
    if (!s) return false;
    return s.dirty() || (!!bookOf(s.id) && print.current.value !== print.current.baseline);
  }, []);

  async function run(fn: () => unknown) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function switchable() {
    return (
      !dirty() || dialogs.confirm({ title: "未保存の変更を破棄しますか？", action: "破棄する" })
    );
  }

  function clearPreview() {
    setPreview((previous) => {
      if (previous?.kind === "pdf") URL.revokeObjectURL(previous.url);
      return null;
    });
  }

  function show(next: EditMode) {
    const s = session.current;
    if (!s) {
      setMode(next);
      return;
    }
    const used = s.show(next, editor.current);
    setMode(used);
    if (used === "visual") setMetadata(s.metadata);
    else setSource(s.current());
  }

  function open(next: ManuscriptSession | null, settings: PrintSettings) {
    setWriting(null);
    setChecking(null);
    setSavePending(null);
    setDashboard(!next);
    session.current = next;
    print.current = settings;
    setManuscriptBase(next?.id ?? "");
    if (next) show("visual");
    clearPreview();
    rerender();
  }

  async function select(id: string, files: string[]) {
    if (!id) {
      open(null, freshPrint());
      return;
    }
    const text = await api.read(id);
    const slug = bookOf(id);
    const settingsId = "books/" + slug + "/print.yaml";
    const original = slug && files.includes(settingsId) ? await api.read(settingsId) : null;
    const value = original ?? defaultPrintSettings;
    open(new ManuscriptSession(id, text), {
      original,
      baseline: value,
      value,
      visible: !!slug && !id.endsWith("/print.yaml"),
    });
    setStatus("");
  }

  async function refresh() {
    return (
      await queryClient.fetchQuery({ queryKey: ["library"], queryFn: api.library, staleTime: 0 })
    ).files;
  }

  async function save() {
    const s = session.current!;
    const text = s.current();
    const createdFile = s.original === null;
    if (createdFile || text !== s.original) {
      await api.write(s.id, text, s.original);
      s.markSaved(text);
    }
    const p = print.current;
    const slug = bookOf(s.id);
    let createdPrintSettings = false;
    if (slug && !s.id.endsWith("/print.yaml") && p.value !== p.baseline) {
      createdPrintSettings = p.original === null;
      await api.write("books/" + slug + "/print.yaml", p.value, p.original);
      p.original = p.baseline = p.value;
    }
    if (savedLibraryChange({ id: s.id, createdFile, createdPrintSettings })) await refresh();
    rerender();
    setStatus(library.data?.online ? "GitHubに保存しました" : "保存しました");
  }

  function requestSave(afterSave?: () => Promise<void>) {
    const current = session.current;
    if (busyRef.current || !current) return;
    const source = current.current();
    if (current.markdown && (current.original === null || source !== current.original)) {
      setSavePending({ session: current, source, afterSave });
      return;
    }
    void run(async () => {
      await save();
      await afterSave?.();
    });
  }

  async function saveChecked() {
    if (!savePending || busyRef.current) return;
    if (
      session.current !== savePending.session ||
      savePending.session.current() !== savePending.source
    )
      throw Error("原稿が変更されました。保存前チェックをやり直してください");
    busyRef.current = true;
    setBusy(true);
    try {
      await save();
      setSavePending(null);
      await savePending.afterSave?.();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function showPreview(pdf: boolean) {
    if (busyRef.current) return;
    if (
      dirty() &&
      !(await dialogs.confirm({
        title: "変更を保存してプレビューしますか？",
        action: "保存して表示",
      }))
    )
      return;
    requestSave(() => renderPreview(pdf));
  }

  async function renderPreview(pdf: boolean) {
    const s = session.current!;
    if (pdf) {
      setStatus("組版中…");
      const blob = await api.bookPdf(bookOf(s.id), !!library.data?.online);
      clearPreview();
      setPreview({ kind: "pdf", url: URL.createObjectURL(blob), name: bookOf(s.id) + ".pdf" });
      setStatus("技術書典向け 本文PDF");
    } else {
      if (library.data!.online) {
        setStatus("プレビュー生成中…");
        const input = await api.preview(s.id);
        const { browserPreview } = await loadPreviewModule();
        const html = await browserPreview(input.id, input.source);
        clearPreview();
        setPreview({
          kind: "zenn",
          url: "about:blank",
          html,
          book: input.book,
          chapter: input.book?.chapters.findIndex((chapter) => chapter.id === input.id),
        });
        setStatus("Zenn記法プレビュー（オンライン版）");
        return;
      }
      const path = s.id.endsWith(".yaml")
        ? s.id.split("/").slice(0, 2).join("/")
        : s.id.slice(0, -3);
      clearPreview();
      setPreview({ kind: "zenn", url: library.data!.zenn + "/" + path });
      setStatus(library.data!.online ? "Zenn記法プレビュー（オンライン版）" : "Zenn公式プレビュー");
    }
  }

  async function previewChapter(index: number) {
    const current = preview;
    if (current?.kind !== "zenn" || !current.book) return;
    const chapter = current.book.chapters[index];
    if (!chapter) return;
    const { browserPreview } = await loadPreviewModule();
    const html = await browserPreview(chapter.id, chapter.source);
    setPreview((previous) =>
      previous === current ? { ...current, html, chapter: index } : previous,
    );
  }

  const onEditorReady = useCallback((vditor: Vditor | null, error?: string) => {
    editor.current = vditor && {
      vditor,
      getValue: () => vditor.getValue(),
      setValue: (markdown) => vditor.setValue(markdown, true),
    };
    if (error) setStatus(error);
    setEditorState((previous) => (vditor ? "ready" : previous === "ready" ? "loading" : "failed"));
  }, []);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      try {
        if (!dirty()) return;
      } catch {
        /* Invalid protected blocks still contain unsaved edits. */
      }
      event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const onSelect = (id: string) =>
    run(async () => {
      if (id === active || !(await switchable())) return;
      await select(id, await refresh());
    });

  const addBook = () =>
    run(async () => {
      if (!(await switchable())) return;
      const values = await dialogs.ask({
        title: "本を作成",
        submit: "作成",
        fields: [
          { name: "slug", label: "本のID", placeholder: "半角英小文字・数字・ハイフンなど" },
          { name: "title", label: "本のタイトル" },
        ],
      });
      if (!values) return;
      await api.createBook(values.slug, values.title);
      await select("books/" + values.slug + "/config.yaml", await refresh());
      setStatus("本を作成しました。「章を追加」で執筆を始められます。");
    });

  const renameBook = () =>
    run(async () => {
      if (!(await switchable())) return;
      const values = await dialogs.ask({
        title: "本のIDを変更",
        description:
          "本のフォルダ名を変更します。ZennでのURLも変わるため、公開済みの本は注意してください。",
        submit: "変更",
        fields: [{ name: "to", label: "新しい本のID", placeholder: book }],
      });
      if (!values || values.to === book) return;
      await api.renameBook(book, values.to);
      const files = await refresh();
      const moved = active.replace("books/" + book + "/", "books/" + values.to + "/");
      // An unsaved new file does not exist in the renamed book, so open its config instead.
      await select(files.includes(moved) ? moved : "books/" + values.to + "/config.yaml", files);
      setStatus("本のIDを変更しました");
    });

  const deleteChapter = () =>
    run(async () => {
      const current = session.current;
      if (!current || !book || !markdown || current.original === null) return;
      if (
        !(await dialogs.confirm({
          title: "この章を削除しますか？",
          description: `${current.id} と本の目次への登録を削除します。未保存の変更も失われます。`,
          action: "章を削除する",
        }))
      )
        return;
      await api.deleteChapter(book, active.split("/").pop()!.slice(0, -3), current.original);
      await select(`books/${book}/config.yaml`, await refresh());
      setStatus("章を削除しました");
    });

  const addChapter = () =>
    run(async () => {
      if (!(await switchable())) return;
      const values = await dialogs.ask({
        title: "章を追加",
        description: "章は本の config.yaml の chapters に登録されます。",
        submit: "追加",
        fields: [
          { name: "chapter", label: "章のID", placeholder: "例: intro" },
          { name: "title", label: "章のタイトル" },
        ],
      });
      if (!values) return;
      const id = await api.createChapter(book, values.chapter, values.title);
      await select(id, await refresh());
      setStatus("章を作成し、本の目次に追加しました");
    });

  const addArticle = () =>
    run(async () => {
      const values = await dialogs.ask({
        title: "記事を作成",
        submit: "作成",
        fields: [
          {
            name: "id",
            label: "記事のID",
            placeholder: "my-first-post",
          },
        ],
      });
      if (!values || !(await switchable())) return;
      const id = "articles/" + values.id + ".md";
      if (library.data?.files.includes(id)) throw Error("同じ名前の原稿があります");
      if (!/^[a-z0-9][a-z0-9._-]*$/.test(values.id))
        throw Error("記事のIDは小文字英数字で始め、小文字英数字・.・_・-を使えます");
      open(new ManuscriptSession(id, null, templateFor(id)), freshPrint());
      setStatus(id + "（未保存）");
    });

  function applyWriting(
    snapshot: { session: ManuscriptSession; source: string },
    task: "rewrite" | "continue",
    suggestion: string,
  ) {
    const current = snapshot.session;
    if (busyRef.current || session.current !== current || current.current() !== snapshot.source) {
      throw Error("原稿が変更されました。ダイアログを開き直してください");
    }
    const { metadata, body } = splitManuscript(snapshot.source);
    const proposed = suggestion.trim() + "\n";
    const separator = /\r?\n\r?\n$/.test(body) ? "" : body.endsWith("\n") ? "\n" : "\n\n";
    const nextBody = task === "rewrite" ? proposed : body + separator + proposed;
    const next = metadata + nextBody;
    if (splitManuscript(proposed).metadata || splitManuscript(next).metadata !== metadata) {
      throw Error("提案の先頭にある YAML ヘッダーを取り除いてください");
    }
    const previousMode = current.mode;
    show("source");
    current.setSource(next);
    show(previousMode);
    setStatus("提案を本文に反映しました（未保存）");
  }

  const insertImage = () =>
    run(async () => {
      const values = await dialogs.ask({
        title: "画像を挿入",
        submit: "挿入",
        fields: [
          { name: "path", label: "画像のパスまたはURL", placeholder: "/images/example.png" },
          { name: "alt", label: "画像の説明（代替テキスト）", optional: true },
        ],
      });
      if (!values) return;
      const { path, alt } = values;
      if (/[<>\r\n]/.test(path) || (/^(?:[a-z]+:|\/\/)/i.test(path) && !/^https?:\/\//i.test(path)))
        throw Error("画像のパスまたはhttp(s)のURLを指定してください");
      const image = "![" + alt.replace(/[\\[\]]/g, "\\$&") + "](<" + path + ">)\n";
      if (mode === "visual" && editor.current) editor.current.vditor.insertMD(image);
      else {
        const area = sourceArea.current!;
        const text =
          area.value.slice(0, area.selectionStart) + image + area.value.slice(area.selectionEnd);
        session.current!.setSource(text);
        setSource(text);
      }
    });

  const editorReady = editorState === "ready";
  const isNew = doc?.original === null;

  return (
    <div className="studio-shell flex min-h-svh flex-col">
      <header className="studio-header flex flex-wrap items-center gap-4 border-b px-5 py-4">
        <div className="flex items-center gap-3">
          <StudioMark />
          <div>
            <p className="brand-caption">ZENN BOOK STUDIO</p>
            <h1 className="text-lg font-semibold">原稿スタジオ</h1>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          {active && (
            <>
              <FileText className="size-4 shrink-0" />
              <span className="truncate" data-testid="active-file">
                {active}
              </span>
            </>
          )}
          {isNew && <Badge variant="secondary">未保存</Badge>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!dashboard && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (await switchable()) open(null, freshPrint());
                })
              }
            >
              Dashboardに戻る
            </Button>
          )}
          {dashboard && (
            <>
              <Button id="add-book" onClick={addBook} disabled={busy || editorState === "loading"}>
                <BookPlus />
                本を作成
              </Button>
              <Button
                variant="outline"
                onClick={addArticle}
                disabled={busy || editorState === "loading"}
              >
                <FilePlus />
                記事を作成
              </Button>
              {onOpenSettings && (
                <Button variant="ghost" onClick={onOpenSettings}>
                  <Settings2 />
                  設定
                </Button>
              )}
            </>
          )}
          {!dashboard && !book && onOpenSettings && (
            <Button variant="ghost" onClick={onOpenSettings}>
              <Settings2 />
              設定
            </Button>
          )}
          <div className={dashboard ? "hidden" : "flex flex-wrap gap-2"}>
            <Button id="save" onClick={() => requestSave()} disabled={busy || !active}>
              <Save />
              保存
            </Button>
            <Button
              id="web"
              variant="outline"
              onClick={() => showPreview(false)}
              disabled={busy || !active}
            >
              <Eye />
              Zennで確認
            </Button>
            {book && (
              <Button
                id="print"
                variant="outline"
                onClick={() => showPreview(true)}
                disabled={busy || !book || library.data?.pdf === false}
              >
                <Printer />
                技術書典向けPDF
              </Button>
            )}
          </div>
        </div>
      </header>
      <output
        id="status"
        aria-live="polite"
        className="block min-h-6 border-b bg-background px-4 py-1 text-sm text-muted-foreground"
      >
        {status ||
          library.error?.message ||
          "原稿を選んで執筆をはじめましょう。変更は「保存」で反映されます。"}
      </output>

      {dashboard && (
        <Dashboard
          library={library.data}
          disabled={busy || editorState === "loading"}
          onSelect={onSelect}
        />
      )}
      <div
        className={
          dashboard
            ? "hidden"
            : book
              ? "workspace-grid grid flex-1 gap-5 p-5 lg:grid-cols-[14rem_minmax(0,1fr)]"
              : "workspace-grid grid flex-1 gap-5 p-5"
        }
      >
        {book && (
          <aside className="manuscript-sidebar flex min-w-0 flex-col gap-5 rounded-lg border p-4">
            <div>
              <p className="eyebrow">LIBRARY</p>
              <h2 className="mt-1 text-base font-semibold">
                {library.data?.bookTitles?.[book] ?? book}
              </h2>
            </div>
            <div className="grid gap-2">
              <Button
                id="add-chapter"
                size="sm"
                variant="outline"
                onClick={addChapter}
                disabled={busy || !book}
              >
                <FilePlus />
                章を追加
              </Button>
              {markdown && (
                <Button
                  id="delete-chapter"
                  size="sm"
                  variant="outline"
                  onClick={deleteChapter}
                  disabled={busy || isNew}
                >
                  <Trash2 />
                  章を削除
                </Button>
              )}
              <Button
                id="rename-book"
                size="sm"
                variant="outline"
                onClick={renameBook}
                disabled={busy || !book}
              >
                <Pencil />
                本のIDを変更
              </Button>
            </div>
            <BookCover
              key={book}
              book={book}
              revision={library.data?.bookCovers?.[book]}
              online={library.data?.online === true}
              disabled={busy}
            />
            <FileTree
              files={(library.data?.files ?? []).filter((id) => bookOf(id) === book)}
              bookTitles={library.data?.bookTitles ?? {}}
              active={active}
              disabled={busy}
              onSelect={onSelect}
            />
            {onOpenSettings && (
              <div className="mt-auto grid gap-3">
                <Separator />
                <Button variant="ghost" className="w-full justify-start" onClick={onOpenSettings}>
                  <Settings2 />
                  設定
                </Button>
              </div>
            )}
          </aside>
        )}

        <main className="editor-column flex min-w-0 flex-col gap-3">
          <div className="pane-heading">
            <span className="eyebrow">WRITE</span>
            <h2>執筆</h2>
          </div>
          <div className="editor-surface">
            {print.current.visible && (
              <Collapsible id="print-options" className="rounded-lg border bg-background">
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" className="w-full justify-start">
                    <Settings2 />
                    紙の本の設定（Zennの設定と分けて保存）
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="grid gap-2 px-3 pb-3">
                  <p className="text-sm text-muted-foreground">
                    判型、書名、著者、発行情報、奥付を指定できます。
                  </p>
                  <Label htmlFor="print-settings">print.yaml</Label>
                  <Textarea
                    id="print-settings"
                    spellCheck={false}
                    className="h-56 font-mono"
                    disabled={busy}
                    defaultValue={print.current.value}
                    key={active + ":print"}
                    onChange={(event) => {
                      print.current.value = event.target.value;
                    }}
                  />
                </CollapsibleContent>
              </Collapsible>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Tabs value={mode} onValueChange={(next) => run(() => show(next as EditMode))}>
                <TabsList aria-label="編集モード">
                  <TabsTrigger
                    id="visual-mode"
                    value="visual"
                    disabled={busy || !markdown || !editorReady}
                  >
                    WYSIWYG
                  </TabsTrigger>
                  <TabsTrigger id="source-mode" value="source" disabled={busy || !active}>
                    Markdown
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                id="insert-image"
                size="sm"
                variant="outline"
                onClick={insertImage}
                disabled={busy || !markdown}
              >
                <ImagePlus />
                画像を挿入
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !markdown}
                onClick={() =>
                  run(() => {
                    const current = session.current;
                    if (!current?.markdown) return;
                    const source = current.current();
                    if (!splitManuscript(source).body.trim()) {
                      setStatus("AI 執筆補助を使うには原稿の本文を入力してください");
                      return;
                    }
                    setWriting({ session: current, source });
                  })
                }
              >
                <Sparkles />
                AI 執筆補助
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !markdown || !lintAvailable}
                title={
                  lintAvailable
                    ? undefined
                    : "原稿ルートの package.json に Textlint または MarkdownLint の依存を追加すると利用できます"
                }
                onClick={() => {
                  const current = session.current;
                  if (current?.markdown && lintAvailable)
                    setChecking({ session: current, source: current.current() });
                }}
              >
                原稿チェック
              </Button>
            </div>

            {checking && (
              <ManuscriptCheck
                source={checking.source}
                enabled={lint}
                onClose={() => setChecking(null)}
                onAI={() => {
                  setWriting(checking);
                  setChecking(null);
                }}
                onLocate={(issue) => {
                  if (
                    session.current !== checking.session ||
                    checking.session.current() !== checking.source
                  ) {
                    setChecking(null);
                    setStatus("原稿が変更されました。もう一度チェックしてください");
                    return;
                  }
                  show("source");
                  const normalized = checking.source.replace(/\r\n?/g, "\n");
                  const lines = normalized.split("\n");
                  const offset =
                    lines
                      .slice(0, issue.line - 1)
                      .reduce((total, line) => total + line.length + 1, 0) +
                    issue.column -
                    1;
                  setChecking(null);
                  requestAnimationFrame(() => {
                    sourceArea.current?.focus();
                    sourceArea.current?.setSelectionRange(
                      offset,
                      Math.min(normalized.length, offset + 1),
                    );
                  });
                }}
              />
            )}

            {savePending && (
              <SaveCheck
                source={savePending.source}
                enabled={lint}
                online={library.data?.online === true}
                onClose={() => setSavePending(null)}
                onSave={saveChecked}
                onApply={(task, suggestion) => {
                  applyWriting(savePending, task, suggestion);
                  setSavePending(null);
                }}
              />
            )}

            {writing && (
              <WritingAssist
                online={library.data?.online === true}
                body={splitManuscript(writing.source).body}
                onClose={() => setWriting(null)}
                onApply={(task, suggestion) => {
                  applyWriting(writing, task, suggestion);
                  setWriting(null);
                }}
              />
            )}

            <div
              id="visual-pane"
              className={
                mode === "visual" ? "editor-mode flex min-h-0 flex-1 flex-col gap-3" : "hidden"
              }
            >
              {markdown && (
                <Collapsible className="rounded-lg border bg-background">
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" className="w-full justify-start">
                      タイトル・公開設定（YAMLヘッダー）
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="grid gap-2 px-3 pb-3">
                    <Label htmlFor="metadata">先頭の --- から末尾の --- までを編集</Label>
                    <Textarea
                      id="metadata"
                      spellCheck={false}
                      className="h-44 font-mono"
                      disabled={busy || !active}
                      value={metadata}
                      onChange={(event) => {
                        setMetadata(event.target.value);
                        if (doc) doc.metadata = event.target.value;
                      }}
                    />
                  </CollapsibleContent>
                </Collapsible>
              )}
              <div className="vditor-surface min-h-0 flex-1 overflow-hidden rounded-lg border bg-background">
                <VditorEditor disabled={busy || !markdown || !active} onReady={onEditorReady} />
              </div>
            </div>

            <div
              id="source-pane"
              className={
                mode === "source" ? "editor-mode flex min-h-0 flex-1 flex-col gap-2" : "hidden"
              }
            >
              <Label htmlFor="source">原稿ソース</Label>
              <Textarea
                id="source"
                ref={sourceArea}
                spellCheck={false}
                className="min-h-0 flex-1 resize-none font-mono"
                disabled={busy || !active}
                value={source}
                onChange={(event) => {
                  session.current?.setSource(event.target.value);
                  setSource(event.target.value);
                }}
              />
            </div>
          </div>
          {mode === "visual" && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              見出し・太字・リスト・リンク・画像・表を編集できます。zenn-preservedブロックはZenn記法を保持します。内容の編集や削除はMarkdownモードで行ってください。
            </p>
          )}
        </main>
      </div>
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) clearPreview();
        }}
      >
        <DialogContent className="preview-modal">
          <DialogHeader className="pr-8">
            <DialogTitle>
              {preview?.kind === "pdf" ? "技術書典向け 本文PDF" : "Zennプレビュー"}
            </DialogTitle>
            <DialogDescription>{active} の仕上がりを確認します。</DialogDescription>
          </DialogHeader>
          {preview?.kind === "zenn" && preview.book && (
            <nav aria-label="本の目次" className="grid gap-2">
              <p className="font-semibold">{preview.book.title}</p>
              {preview.book.summary && (
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {preview.book.summary}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="preview-chapter">目次</Label>
                <select
                  id="preview-chapter"
                  className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1"
                  value={preview.chapter ?? 0}
                  disabled={busy}
                  onChange={(event) => run(() => previewChapter(Number(event.target.value)))}
                >
                  {preview.book.chapters.map((chapter, index) => (
                    <option key={chapter.id} value={index}>
                      {index + 1}. {chapter.title}
                    </option>
                  ))}
                </select>
                <Button
                  variant="outline"
                  disabled={busy || (preview.chapter ?? 0) <= 0}
                  onClick={() => run(() => previewChapter((preview.chapter ?? 0) - 1))}
                >
                  前の章
                </Button>
                <Button
                  variant="outline"
                  disabled={busy || (preview.chapter ?? 0) >= preview.book.chapters.length - 1}
                  onClick={() => run(() => previewChapter((preview.chapter ?? 0) + 1))}
                >
                  次の章
                </Button>
              </div>
            </nav>
          )}
          <iframe
            id="preview"
            title="Zennまたは本のPDFプレビュー"
            src={preview?.url ?? "about:blank"}
            srcDoc={preview?.kind === "zenn" ? preview.html : undefined}
            sandbox={preview?.kind === "zenn" && preview.html ? "allow-same-origin" : undefined}
            className="min-h-0 w-full flex-1 rounded-md border bg-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-3xl text-sm text-muted-foreground">
              {preview?.kind === "pdf"
                ? "PDFはcover.pngがあれば表紙に使い、なければ扉を生成します。目次・本文・奥付を含みます。背幅・塗り足しなど、印刷所の入稿仕様は別途調整してください。"
                : "表示を確認したら、閉じて執筆に戻れます。"}
            </p>
            <div className="ml-auto flex gap-2">
              {preview?.kind === "pdf" && (
                <Button asChild>
                  <a id="download" href={preview.url} download={preview.name}>
                    <Download />
                    PDFをダウンロード
                  </a>
                </Button>
              )}
              <DialogClose asChild>
                <Button variant="outline">閉じて執筆に戻る</Button>
              </DialogClose>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
