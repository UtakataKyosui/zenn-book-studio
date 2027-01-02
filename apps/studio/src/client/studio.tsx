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
import { SupportContact } from "@/components/support-contact";
import { HelpDialog } from "@/components/help-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookPlus,
  Download,
  Eye,
  FilePlus,
  FileText,
  ImagePlus,
  LifeBuoy,
  ListTree,
  Pencil,
  Printer,
  Save,
  Trash2,
  Settings2,
  Sparkles,
  Undo2,
} from "lucide-react";
import { splitManuscript } from "@utakatakyosui/zenn-manuscript";
import { chapterFree, setChapterFree } from "@/lib/chapter-access";
import { bookTocDepth, isTocDepth, setBookTocDepth, type TocDepth } from "@/lib/toc-depth";
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type Vditor from "vditor";
import { useDialogs } from "@/components/dialogs";
import { FileTree } from "@/components/file-tree";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { coverBase64 } from "../shared/book-cover";
import { fixManuscriptSource } from "@/lib/manuscript-lint";
import {
  aiCheckOnSave,
  autofixOnSave,
  notationRules,
  saveCheckOnSave,
  wrapTerms,
} from "@/lib/writing-settings";
import { describeAutoFix, type AutoFixed } from "@/lib/auto-fix";
import { detectImage } from "../shared/image-upload";
import { wrapMarkFor, wrapTextareaSelection } from "@/lib/selection-wrap";
import { LazyVditorEditor } from "@/components/lazy-vditor-editor";
import { preloadEditorModule, whenIdle } from "@/lib/editor-module";
import { WritingAssist } from "@/components/writing-assist";
import { SaveCheck } from "@/components/save-check";
import { preservedLabel } from "@/lib/preserved-label";
import { BookCover } from "@/components/book-cover";
import { PrintDesign } from "@/components/print-design";
import { BookPreviewNavigation, tocDepthOptions } from "@/components/book-preview-navigation";
import { loadPreviewModule } from "@/lib/preview-module";
import { ManuscriptCheck } from "@/components/manuscript-check";
import { bookOf, defaultPrintSettings, templateFor, type BookPreview } from "@/lib/api";
import { useWorkspaceApi } from "@/lib/workspace-api";
import { savedLibraryChange } from "@/lib/library-refresh";
import { cachedLibrary, storeLibrary } from "@/lib/offline-cache";
import { withViewTransition } from "@/lib/view-transition";
import { currentRoute, followLink, navigate, useRoute } from "@/lib/route";
import { ManuscriptSession, type EditMode, type MarkdownEditor } from "@/lib/session";
import {
  LiveZennPreview,
  zennPreviewSandbox,
  type PreviewLayout,
} from "@/components/live-zenn-preview";
import { PdfFrame } from "@/components/pdf-frame";
import { answerUnsavedChecks, isDesktop, savePdf } from "@/lib/desktop";

type Preview =
  | { kind: "zenn"; url: string; html?: string; book?: BookPreview; chapter?: number }
  | { kind: "pdf"; url: string; name: string }
  | { kind: "pdf-loading" }
  | { kind: "error"; message: string; font: boolean }
  | null;

/** Turns a typesetting failure into a message that leads with what to do. */
function pdfFailure(error: unknown): Extract<Preview, { kind: "error" }> {
  const raw = error instanceof Error ? error.message : String(error);
  const message = raw
    .replace(/^Typstで組版できません:\s*/, "")
    .replace(/panicked with:\s*/g, "")
    .replace(/^"|"$/g, "")
    .trim();
  return { kind: "error", message, font: /フォント/.test(message) };
}

const timeFormat = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit" });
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

const desktop = window.matchMedia("(min-width: 1024px)");
function subscribeDesktop(listener: () => void) {
  desktop.addEventListener("change", listener);
  return () => desktop.removeEventListener("change", listener);
}

/** How long a manuscript read ahead of a click may stand in for reading it at the click. */
const prefetchLifetime = 20_000;

export function Studio({
  onOpenSettings,
  previewLayout = "modal",
  libraryCacheKey = null,
}: {
  onOpenSettings?: () => void;
  previewLayout?: PreviewLayout;
  /** Where the browser keeps this repository's last library index; null keeps none. */
  libraryCacheKey?: string | null;
} = {}) {
  const dialogs = useDialogs();
  const api = useWorkspaceApi();
  const queryClient = useQueryClient();
  // The last index this browser saw is drawn at once; the server's current one replaces it.
  const library = useQuery({
    queryKey: ["library", api.workspace],
    queryFn: api.library,
    placeholderData: () => cachedLibrary(libraryCacheKey),
  });
  const fetchedLibrary = library.isPlaceholderData ? undefined : library.data;
  useEffect(() => {
    if (fetchedLibrary) storeLibrary(libraryCacheKey, fetchedLibrary);
  }, [fetchedLibrary, libraryCacheKey]);
  /** Manuscripts read ahead while the pointer rests on their cards, by ID. */
  const prefetched = useRef(new Map<string, { at: number; text: Promise<string> }>());
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const session = useRef<ManuscriptSession | null>(null);
  const print = useRef<PrintSettings>(freshPrint());
  const editor = useRef<(MarkdownEditor & { vditor: Vditor }) | null>(null);
  const sourceArea = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);
  const [editorState, setEditorState] = useState<"loading" | "ready" | "failed">("loading");
  // The WYSIWYG editor is a lazy chunk. It mounts once a manuscript is likely to open (a hovered
  // card, an idle dashboard, or a manuscript address), not with the dashboard.
  const [editorWanted, setEditorWanted] = useState(() => currentRoute().page === "manuscript");
  const editorSettled = useRef(false);
  const editorWaiters = useRef<(() => void)[]>([]);
  const [operating, setBusy] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const busy = operating || loadingRoute;
  const [mode, setMode] = useState<EditMode>("visual");
  const [source, setSource] = useState("");
  const [metadata, setMetadata] = useState("");
  const [status, setStatus] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  // Remount the raw print.yaml editor after the design form rewrites it, and the form after the raw editor changes it.
  const [printRev, setPrintRev] = useState(0);
  const [designRev, setDesignRev] = useState(0);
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
    action: string;
    afterSave?: () => Promise<void>;
    autoFixed: AutoFixed | null;
  } | null>(null);
  /**
   * The text before the last AI suggestion was applied, and the text it produced. Undo is only
   * offered while the manuscript still equals `applied`, so later writing is never discarded.
   */
  const [undo, setUndo] = useState<{
    session: ManuscriptSession;
    source: string;
    applied: string;
  } | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  /** On narrow screens the book's chapter list opens as a drawer so the editor keeps its place. */
  const [outlineOpen, setOutlineOpen] = useState(false);
  const inputFrame = useRef(0);

  const doc = session.current;
  const active = doc?.id ?? "";
  const book = bookOf(active);
  const markdown = active.endsWith(".md");
  const desktopLayout = useSyncExternalStore(subscribeDesktop, () => desktop.matches);
  const sidePreview =
    !dashboard && (markdown || !!book) && previewLayout === "side" && desktopLayout;
  const pdfInSide = sidePreview && preview !== null && preview.kind !== "zenn";
  const modalOpen = preview !== null && preview.kind !== "pdf-loading" && !pdfInSide;
  const lint = library.data?.lint ?? { markdownlint: false, textlint: false };
  const lintAvailable = lint.markdownlint || lint.textlint;

  const dirty = useCallback((text?: string) => {
    const s = session.current;
    if (!s) return false;
    return (
      (text === undefined ? s.dirty() : text !== s.original) ||
      (!!bookOf(s.id) && print.current.value !== print.current.baseline)
    );
  }, []);

  /** Unsaved state for display; broken Zenn markers still count as unsaved edits. */
  function unsaved(text?: string) {
    try {
      return dirty(text);
    } catch {
      return true;
    }
  }

  /** Whether the Markdown body or front matter differs from the saved file. */
  function markdownChanged(current: ManuscriptSession) {
    return (
      current.markdown && (current.original === null || current.current() !== current.original)
    );
  }

  /** Edits make earlier messages stale; the header shows the unsaved state instead. */
  const edited = useCallback(() => {
    cancelAnimationFrame(inputFrame.current);
    inputFrame.current = requestAnimationFrame(() => {
      setStatus("");
      rerender();
    });
  }, []);

  /**
   * Vditor reports an edit only after its undo delay, when a quick save may already have stored it.
   * The save's message then still holds, so only unsaved edits clear it.
   */
  function editReported() {
    if (unsaved()) edited();
    else rerender();
  }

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
    setPreview(null);
  }

  const pdfUrl = preview?.kind === "pdf" ? preview.url : undefined;
  useEffect(() => {
    if (pdfUrl) return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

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

  /** Starts loading and mounting the WYSIWYG editor; harmless to call again. */
  function requestEditor() {
    preloadEditorModule();
    setEditorWanted(true);
  }

  /**
   * Resolves once the WYSIWYG editor has started or failed (and the page fell back to the
   * Markdown mode), so that showing a manuscript can hand it to the editor.
   */
  function editorSettledPromise() {
    requestEditor();
    if (editorSettled.current) return Promise.resolve();
    return new Promise<void>((resolve) => editorWaiters.current.push(resolve));
  }

  function open(next: ManuscriptSession | null, settings: PrintSettings) {
    // What the rest of the app reads changes now; the screen follows inside a view transition.
    session.current = next;
    print.current = settings;
    setManuscriptBase(next?.id ?? "");
    navigate(next ? { page: "manuscript", id: next.id } : { page: "dashboard" });
    withViewTransition(() => {
      setWriting(null);
      setChecking(null);
      setSavePending(null);
      setUndo(null);
      setSavedAt(null);
      setPrintOpen(false);
      setOutlineOpen(false);
      setDashboard(!next);
      // A later open() may have replaced the manuscript before this ran.
      if (next && session.current === next) show("visual");
      clearPreview();
      rerender();
    });
  }

  async function select(
    id: string,
    files: string[],
    navigation?: { signal: AbortSignal; current: () => boolean },
  ) {
    if (!id) {
      open(null, freshPrint());
      return;
    }
    const slug = bookOf(id);
    const settingsId = "books/" + slug + "/print.yaml";
    // Both files are read at once; a copy read ahead on hover saves the wait.
    const [text, original] = await Promise.all([
      readAhead(id) ?? api.read(id, navigation?.signal),
      slug && files.includes(settingsId)
        ? (readAhead(settingsId) ?? api.read(settingsId, navigation?.signal))
        : null,
      editorSettledPromise(),
    ]);
    if (navigation && !navigation.current()) return;
    const value = original ?? defaultPrintSettings;
    open(new ManuscriptSession(id, text), {
      original,
      baseline: value,
      value,
      visible: !!slug && !id.endsWith("/print.yaml"),
    });
    setStatus("");
  }

  /** A recent read-ahead of `id`, used once; reading again after it is always fresh. */
  function readAhead(id: string) {
    const entry = prefetched.current.get(id);
    prefetched.current.delete(id);
    return entry && Date.now() - entry.at < prefetchLifetime ? entry.text : undefined;
  }

  /** Starts reading a manuscript the writer is about to open, with its book's print settings. */
  function prefetch(id: string) {
    requestEditor();
    const files = library.data?.files ?? [];
    const slug = bookOf(id);
    const ids = [id, ...(slug ? ["books/" + slug + "/print.yaml"] : [])];
    for (const target of ids) {
      if (!files.includes(target)) continue;
      const known = prefetched.current.get(target);
      if (known && Date.now() - known.at < prefetchLifetime) continue;
      const text = api.read(target);
      // An unused or failed read-ahead is dropped; opening the manuscript reads it again.
      text.catch(() => prefetched.current.delete(target));
      prefetched.current.set(target, { at: Date.now(), text });
    }
  }

  async function refresh() {
    return (
      await queryClient.fetchQuery({
        queryKey: ["library", api.workspace],
        queryFn: api.library,
        staleTime: 0,
      })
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
    setUndo(null);
    setSavedAt(new Date());
    rerender();
    setStatus(library.data?.online ? "GitHubに保存しました" : "保存しました");
  }

  /** Whether saving a changed manuscript opens the pre-save check. */
  function showsSaveCheck() {
    return (saveCheckOnSave() && lintAvailable) || aiCheckOnSave();
  }

  /** `force` overrides the writer's setting: true fixes, unifies spellings and wraps terms, false does none. */
  function autoFixSettings(force?: boolean) {
    if (force === false) return { terms: [], notation: [], autofix: false };
    return {
      terms: wrapTerms(),
      notation: notationRules(),
      autofix: (force ?? autofixOnSave()) && lintAvailable,
    };
  }

  /**
   * Puts the writer's terms in backticks and applies the fixes Lint can make, so the save check and
   * the saved file both have the fixed text. Resolves with what was done, or null when nothing was.
   */
  async function applyAutoFix(
    current: ManuscriptSession,
    settings: ReturnType<typeof autoFixSettings>,
  ): Promise<AutoFixed | null> {
    const before = current.current();
    const result = await fixManuscriptSource(before, lint, settings, new AbortController().signal);
    if (session.current !== current || current.current() !== before)
      throw Error("原稿が変更されました。もう一度保存してください");
    if (result.source === before) return null;
    const previousMode = current.mode;
    show("source");
    current.setSource(result.source);
    show(previousMode);
    setUndo({ session: current, source: before, applied: current.current() });
    return { wrapped: result.wrapped, unified: result.unified, fixed: result.fixed };
  }

  /** Saves, first showing the pre-save check when there is Lint or the writer asked for the AI review. */
  async function requestSave(afterSave?: () => Promise<void>, action = "保存", autoFix?: boolean) {
    const current = session.current;
    if (busyRef.current || !current) return;
    let autoFixed: AutoFixed | null = null;
    const settings = autoFixSettings(autoFix);
    if (
      markdownChanged(current) &&
      (settings.terms.length > 0 || settings.notation.length > 0 || settings.autofix)
    ) {
      busyRef.current = true;
      setBusy(true);
      try {
        autoFixed = await applyAutoFix(current, settings);
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "自動修正に失敗したため、保存を中止しました。設定で自動修正を無効にできます",
        );
        return;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      if (session.current !== current) return;
    }
    const source = current.current();
    if (markdownChanged(current) && showsSaveCheck()) {
      if (autoFixed) setStatus(`${describeAutoFix(autoFixed)}を適用しました（未保存）`);
      setSavePending({ session: current, source, action, afterSave, autoFixed });
      return;
    }
    await run(async () => {
      await save();
      if (autoFixed) setStatus(`保存しました（${describeAutoFix(autoFixed)}）`);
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
    const current = session.current;
    // The pre-save check already asks before saving, so it replaces the confirmation.
    if (current && markdownChanged(current) && showsSaveCheck()) {
      void requestSave(() => renderPreview(pdf), "保存して表示");
      return;
    }
    if (
      dirty() &&
      !(await dialogs.confirm({
        title: "変更を保存してプレビューしますか？",
        action: "保存して表示",
      }))
    )
      return;
    void requestSave(() => renderPreview(pdf), "保存して表示");
  }

  async function renderPreview(pdf: boolean) {
    const s = session.current!;
    if (pdf) {
      if (sidePreview) setPreview({ kind: "pdf-loading" });
      setStatus("組版中…");
      let blob: Blob;
      try {
        blob = await api.bookPdf(bookOf(s.id), !!library.data?.online);
      } catch (error) {
        setPreview(pdfFailure(error));
        setStatus("PDF を作成できませんでした");
        return;
      }
      setPreview({ kind: "pdf", url: URL.createObjectURL(blob), name: bookOf(s.id) + ".pdf" });
      setStatus("技術書典向け 本文PDF");
    } else {
      if (library.data!.online) {
        setStatus("プレビュー生成中…");
        const input = await api.preview(s.id);
        const bookPreview = input.book
          ? {
              ...input.book,
              tocDepth: s.id.endsWith("/config.yaml")
                ? (bookTocDepth(s.current()) ?? input.book.tocDepth ?? 2)
                : (input.book.tocDepth ?? 2),
            }
          : undefined;
        const { browserPreview } = await loadPreviewModule();
        const html = await browserPreview(
          input.id,
          input.source,
          bookPreview ? bookPreview.tocDepth : 0,
        );
        setPreview({
          kind: "zenn",
          url: "about:blank",
          html,
          book: bookPreview,
          chapter: bookPreview?.chapters.findIndex((chapter) => chapter.id === input.id),
        });
        setStatus("Zenn記法プレビュー（オンライン版）");
        return;
      }
      const path = s.id.endsWith(".yaml")
        ? s.id.split("/").slice(0, 2).join("/")
        : s.id.slice(0, -3);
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
    const html = await browserPreview(chapter.id, chapter.source, current.book.tocDepth ?? 2);
    setPreview((previous) =>
      previous === current ? { ...current, html, chapter: index } : previous,
    );
  }

  async function previewTocDepth(depth: TocDepth) {
    const current = preview;
    if (current?.kind !== "zenn" || !current.book) return;
    const chapter = current.book.chapters[current.chapter ?? 0];
    if (!chapter) return;
    const { browserPreview } = await loadPreviewModule();
    const html = await browserPreview(chapter.id, chapter.source, depth);
    setPreview((previous) =>
      previous === current
        ? { ...current, html, book: { ...current.book!, tocDepth: depth } }
        : previous,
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
    editorSettled.current = true;
    for (const resolve of editorWaiters.current.splice(0)) resolve();
  }, []);

  useEffect(() => {
    const unsavedNow = () => {
      try {
        return dirty();
      } catch {
        /* Invalid protected blocks still contain unsaved edits. */
        return true;
      }
    };
    const desktop = answerUnsavedChecks(unsavedNow);
    const guard = (event: BeforeUnloadEvent) => {
      if (!desktop.leaving() && unsavedNow()) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      desktop.stop();
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty]);

  // Once the dashboard has drawn, the editor loads in idle time so that opening a manuscript
  // does not wait for it.
  useEffect(() => {
    if (dashboard && !editorWanted) return whenIdle(requestEditor);
  }, [dashboard, editorWanted]);

  const route = useRoute();
  // The settings page opens over whichever screen is behind it, so it does not change the manuscript.
  const routeId =
    route.page === "manuscript" ? route.id : route.page === "dashboard" ? "" : undefined;
  const pathname = location.pathname;
  // The cached index only fills the dashboard: which manuscripts exist, and whether a book has a
  // print.yaml, are decided from the server's current index.
  // Opening a manuscript waits for the editor itself (select), so routing need not.
  const routable = fetchedLibrary !== undefined;
  useEffect(() => {
    setLoadingRoute(false);
    if (routeId === undefined || !routable || routeId === (session.current?.id ?? "")) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && location.pathname === pathname;
    const keep = (replace: boolean) => {
      if (!current()) return;
      navigate(
        session.current ? { page: "manuscript", id: session.current.id } : { page: "dashboard" },
        { replace },
      );
    };
    void (async () => {
      // The back and forward buttons have already changed the address, so a refusal restores it.
      if (busyRef.current) return keep(false);
      const files = fetchedLibrary!.files;
      if (routeId && !files.includes(routeId)) {
        setStatus(`原稿が見つかりません: ${routeId}`);
        return keep(true);
      }
      try {
        if (!(await switchable())) return keep(false);
        if (!current()) return;
        if (busyRef.current) return keep(false);
        setLoadingRoute(true);
        await select(routeId, files, {
          signal: controller.signal,
          current: () => current() && !busyRef.current,
        });
        if ((session.current?.id ?? "") !== routeId) keep(!busyRef.current);
      } catch (error) {
        if (!current()) return;
        setStatus(error instanceof Error ? error.message : String(error));
        keep(true);
      } finally {
        if (current()) setLoadingRoute(false);
      }
    })();
    return () => controller.abort();
  }, [pathname, routeId, routable]);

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

  const renameChapter = () =>
    run(async () => {
      if (!book || !markdown || !(await switchable())) return;
      const chapter = active.split("/").pop()!.slice(0, -3);
      const values = await dialogs.ask({
        title: "章のIDを変更",
        description:
          "章のファイル名と本の目次の登録を変更します。ZennでのURLも変わるため、公開済みの本は注意してください。",
        submit: "変更",
        fields: [
          {
            name: "to",
            label: "新しい章のID",
            placeholder: chapter.replace(/^\d+\./, ""),
          },
        ],
      });
      if (!values || values.to === chapter) return;
      const id = await api.renameChapter(book, chapter, values.to);
      await select(id, await refresh());
      setStatus("章のIDを変更しました");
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
          destructive: true,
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
        description: "章は現在の並び順の末尾に追加されます。",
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
      await editorSettledPromise();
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
    setUndo({ session: current, source: snapshot.source, applied: current.current() });
    setStatus("提案を本文に反映しました（未保存）");
  }

  /** Whether undo would only revert the suggestion, with no writing done since. */
  function undoable() {
    if (!undo || session.current !== undo.session) return false;
    try {
      return undo.session.current() === undo.applied;
    } catch {
      return false;
    }
  }

  function undoWriting() {
    const last = undo;
    if (!last || busyRef.current || !undoable()) {
      setUndo(null);
      return;
    }
    const previousMode = last.session.mode;
    show("source");
    last.session.setSource(last.source);
    show(previousMode);
    setUndo(null);
    setStatus("提案を反映する前の本文に戻しました（未保存）");
  }

  /** Opens a Zenn block the WYSIWYG editor keeps as a marker, in the Markdown source. */
  function editPreserved(id: string) {
    const current = session.current;
    const block = current?.preservedBlocks.find((candidate) => candidate.id === id);
    if (!current || !block || busyRef.current) return;
    show("source");
    const text = current.current();
    const at = text.indexOf(block.raw.replace(/\n$/, ""));
    requestAnimationFrame(() => {
      const area = sourceArea.current;
      if (!area) return;
      area.focus();
      if (at >= 0) area.setSelectionRange(at, at + block.raw.replace(/\n$/, "").length);
    });
    setStatus("Zenn 記法の箇所を Markdown モードで開きました");
  }

  const describePreserved = useCallback((id: string) => {
    const block = session.current?.preservedBlocks.find((candidate) => candidate.id === id);
    return block && preservedLabel(block.raw);
  }, []);

  const saveShortcut = useRef<(autoFix: boolean) => void>(() => {});
  saveShortcut.current = (autoFix) => {
    if (!dashboard && session.current) void requestSave(undefined, "保存", autoFix);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveShortcut.current(event.shiftKey);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const insertImage = () =>
    run(async () => {
      const answer = await dialogs.askWithFiles({
        title: "画像を挿入",
        description: "パソコンの画像を選ぶと、リポジトリの images フォルダーに保存して挿入します。",
        submit: "挿入",
        fields: [
          {
            name: "file",
            label: "パソコンの画像ファイル",
            accept: "image/png,image/jpeg,image/gif,image/webp",
            optional: true,
          },
          {
            name: "path",
            label: "または、画像のパスまたはURL",
            placeholder: "/images/example.png",
            optional: true,
          },
          { name: "alt", label: "画像の説明（代替テキスト）", optional: true },
        ],
      });
      if (!answer) return;
      const { alt } = answer.values;
      const file = answer.files.file;
      if (!file && !answer.values.path.trim())
        throw Error("画像のファイルか、画像のパスまたはURLを指定してください");
      let path = answer.values.path;
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        detectImage(bytes);
        path = await api.uploadImage(file.name, coverBase64(bytes));
      }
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
      if (file) setStatus(`画像を ${path} に保存して挿入しました。保存すると原稿に反映されます。`);
    });

  const editorReady = editorState === "ready";
  const isNew = doc?.original === null;
  let previewSource: string | undefined;
  let previewSourceError: string | undefined;
  if (sidePreview && doc) {
    try {
      previewSource = doc.current();
    } catch (error) {
      previewSourceError = error instanceof Error ? error.message : String(error);
    }
  }
  const changed = !!doc && (previewSourceError !== undefined || unsaved(previewSource));
  const chapterAccess =
    book && markdown && doc
      ? {
          free: chapterFree(doc.currentMetadata),
          onToggle: () => {
            void run(async () => {
              const free = chapterFree(doc.currentMetadata);
              if (free === null) return;
              doc.updateMetadata((metadata) => setChapterFree(metadata, !free));
              if (doc.mode === "source") setSource(doc.current());
              else setMetadata(doc.currentMetadata);
              edited();
            });
          },
        }
      : undefined;
  const configFile = active.endsWith("/config.yaml");
  const configTocDepth = configFile && doc ? bookTocDepth(source) : null;
  const sidebarFiles = (library.data?.files ?? []).filter((id) => bookOf(id) === book);
  const pdfError = preview?.kind === "error" && (
    <div
      role="alert"
      className="grid gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm"
    >
      <p className="font-semibold">PDF を作成できませんでした</p>
      {preview.font ? (
        <p>
          日本語フォントが見つかりません。Noto Serif CJK JP や Source Han Serif JP
          などをインストールするか、紙の本の設定（print.yaml）の fontDir
          にフォントのフォルダを指定してから、もう一度お試しください。
        </p>
      ) : (
        <p>{preview.message}</p>
      )}
    </div>
  );
  const pdfSettings = preview?.kind === "error" && print.current.visible && (
    <Button
      variant="outline"
      onClick={() => {
        clearPreview();
        setPrintOpen(true);
      }}
    >
      <Settings2 />
      紙の本の設定を開く
    </Button>
  );
  const pdfDownload = preview?.kind === "pdf" && (
    <a
      id="download"
      data-slot="button"
      href={preview.url}
      download={preview.name}
      onClick={(event) => {
        if (!isDesktop()) return;
        event.preventDefault();
        savePdf(preview.url, preview.name).then(
          (saved) => saved && setStatus("PDF を保存しました"),
          (error: unknown) => setStatus(String(error)),
        );
      }}
      className={buttonVariants()}
    >
      <Download />
      PDFをダウンロード
    </a>
  );
  const previewFrameId = pdfInSide ? "side-preview" : "preview";
  const previewFrameClass = "min-h-0 w-full flex-1 rounded-md border bg-white";
  const previewFrame =
    preview?.kind === "pdf" ? (
      <PdfFrame
        id={previewFrameId}
        title="技術同人誌のPDFプレビュー"
        url={preview.url}
        name={preview.name}
        className={previewFrameClass}
      />
    ) : (
      preview?.kind === "zenn" && (
        <iframe
          id={previewFrameId}
          title="Zennプレビュー"
          src={preview.url}
          srcDoc={preview.html}
          sandbox={preview.html ? zennPreviewSandbox : undefined}
          className={previewFrameClass}
        />
      )
    );
  const bookTitle = library.data?.bookTitles?.[book] ?? book;
  /** The drawer closes first, so the dialog an action opens is not stacked on top of it. */
  const closingOutline = (action: () => unknown) => () => {
    setOutlineOpen(false);
    return action();
  };
  const sidebarBody = (
    <>
      <FileTree
        files={sidebarFiles}
        bookTitles={library.data?.bookTitles ?? {}}
        titles={library.data?.articleTitles ?? {}}
        active={active}
        disabled={busy}
        onSelect={(id) => {
          setOutlineOpen(false);
          return onSelect(id);
        }}
        chapterAccess={chapterAccess}
        onRenameChapter={book ? closingOutline(renameChapter) : undefined}
      />
      {chapterAccess && (
        <p className="text-xs text-muted-foreground">
          本の価格が0円の場合は、すべての章が無料です。
        </p>
      )}
      {book && (
        <>
          <Button
            id="add-chapter"
            size="sm"
            variant="outline"
            onClick={closingOutline(addChapter)}
            disabled={busy || !book}
          >
            <FilePlus />
            章を追加
          </Button>
          <Collapsible
            id="book-settings"
            key={active}
            className="rounded-md border"
            defaultOpen={active.endsWith("/config.yaml")}
          >
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" className="w-full justify-start" />}
            >
              <Settings2 />
              本の設定・表紙
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-2 px-2 pb-2">
              {configFile && (
                <div className="grid gap-1 rounded-md border p-2">
                  <Label htmlFor="config-toc-depth" className="text-xs">
                    章内目次（toc_depth）
                  </Label>
                  <select
                    id="config-toc-depth"
                    className="rounded-md border bg-background px-2 py-1 text-sm"
                    value={configTocDepth ?? 2}
                    disabled={busy || configTocDepth === null}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (!doc || !isTocDepth(next)) return;
                      const updated = setBookTocDepth(doc.current(), next);
                      doc.setSource(updated);
                      setSource(updated);
                      edited();
                    }}
                  >
                    {tocDepthOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {configTocDepth === null && (
                    <p className="text-xs text-muted-foreground">
                      config.yaml の書式を確認してください
                    </p>
                  )}
                </div>
              )}
              {markdown && (
                <Button
                  id="delete-chapter"
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={closingOutline(deleteChapter)}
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
                onClick={closingOutline(renameBook)}
                disabled={busy || !book}
              >
                <Pencil />
                本のIDを変更
              </Button>
              <BookCover
                key={book}
                book={book}
                title={library.data?.bookTitles?.[book] ?? book}
                revision={library.data?.bookCovers?.[book]}
                jpegRevision={library.data?.bookJpegCovers?.[book]}
                online={library.data?.online === true}
                disabled={busy}
              />
            </CollapsibleContent>
          </Collapsible>
        </>
      )}
    </>
  );
  return (
    <div className="studio-shell flex min-h-svh flex-col">
      <div
        className="loading-bar"
        data-active={loadingRoute || operating || library.isFetching}
        aria-hidden="true"
      />
      <header
        className={
          "studio-header flex flex-wrap items-center gap-4 border-b px-5 py-4" +
          (dashboard ? "" : " editing")
        }
      >
        <div className="studio-brand flex items-center gap-3">
          <StudioMark />
          <div>
            <p className="brand-caption">ZENN BOOK STUDIO</p>
            <p className="text-lg font-semibold">原稿スタジオ</p>
          </div>
        </div>
        <div className="studio-file flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          {active && (
            <>
              {book && !desktopLayout ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="outline-toggle min-w-0 justify-start"
                  aria-haspopup="dialog"
                  aria-expanded={outlineOpen}
                  aria-controls="manuscript-sidebar"
                  onClick={() => setOutlineOpen(true)}
                >
                  <ListTree />
                  <span className="sr-only">目次・本の設定：</span>
                  <span className="truncate" data-testid="active-file">
                    {active}
                  </span>
                </Button>
              ) : (
                <>
                  <FileText className="size-4 shrink-0" />
                  <span className="truncate" data-testid="active-file">
                    {active}
                  </span>
                </>
              )}
            </>
          )}
          {active &&
            (isNew ? (
              <Badge variant="secondary" data-testid="save-state">
                新規・未保存
              </Badge>
            ) : changed ? (
              <Badge className="bg-amber-100 text-amber-900" data-testid="save-state">
                未保存の変更
              </Badge>
            ) : savedAt ? (
              <span className="shrink-0 text-xs" data-testid="save-state">
                {timeFormat.format(savedAt)} に保存済み
              </span>
            ) : null)}
        </div>
        <div className="studio-actions ml-auto flex flex-wrap items-center gap-2">
          {!dashboard && (
            <Button
              variant="outline"
              disabled={busy}
              title="原稿一覧に戻る"
              onClick={() =>
                run(async () => {
                  if (await switchable()) open(null, freshPrint());
                })
              }
            >
              <ArrowLeft className="sm:hidden" />
              <span className="max-sm:sr-only">原稿一覧に戻る</span>
            </Button>
          )}
          {dashboard && (
            <>
              <Button id="add-book" onClick={addBook} disabled={busy}>
                <BookPlus />
                本を作成
              </Button>
              <Button variant="outline" onClick={addArticle} disabled={busy}>
                <FilePlus />
                記事を作成
              </Button>
              {onOpenSettings && (
                <a
                  data-slot="button"
                  href="/settings"
                  className={buttonVariants({ variant: "ghost" })}
                  onClick={(event) => followLink(event, onOpenSettings)}
                >
                  <Settings2 />
                  設定
                </a>
              )}
            </>
          )}
          <div className={dashboard ? "hidden" : "flex gap-2 sm:flex-wrap"}>
            <Button
              id="save"
              onClick={() => void requestSave()}
              disabled={busy || !active}
              title="保存（Ctrl+S / ⌘S、自動修正つきは Ctrl+Shift+S / ⌘+Shift+S）"
              aria-keyshortcuts="Control+S Meta+S Control+Shift+S Meta+Shift+S"
            >
              <Save />
              保存
            </Button>
            {(!sidePreview || book) && (
              <Button
                id="web"
                variant={sidePreview && !pdfInSide ? "secondary" : "outline"}
                onClick={() => {
                  if (!sidePreview) {
                    void showPreview(false);
                  } else if (pdfInSide) {
                    clearPreview();
                    setStatus("");
                  }
                }}
                disabled={busy || !active}
                aria-pressed={sidePreview ? !pdfInSide : undefined}
              >
                <Eye />
                <span className="sm:hidden">確認</span>
                <span className="max-sm:sr-only">Zennで確認</span>
              </Button>
            )}
            {book && (
              <Button
                id="print"
                variant={pdfInSide ? "secondary" : "outline"}
                onClick={() => showPreview(true)}
                disabled={busy || !book || library.data?.pdf === false}
                aria-pressed={sidePreview ? pdfInSide : undefined}
              >
                <Printer />
                <span className="sm:hidden">PDF</span>
                <span className="max-sm:sr-only">技術書典向けPDF</span>
              </Button>
            )}
          </div>
          {!dashboard && onOpenSettings && (
            <a
              data-slot="button"
              href="/settings"
              className={buttonVariants({ variant: "ghost" })}
              title="設定"
              onClick={(event) => followLink(event, onOpenSettings)}
            >
              <Settings2 />
              <span className="max-sm:sr-only">設定</span>
            </a>
          )}
          <Button
            variant="ghost"
            title="使い方・不具合の報告"
            aria-haspopup="dialog"
            onClick={() => setHelpOpen(true)}
          >
            <LifeBuoy />
            <span className="max-sm:sr-only">ヘルプ</span>
          </Button>
        </div>
        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      </header>
      <output
        id="status"
        aria-live="polite"
        className="block min-h-6 border-b bg-background px-4 py-1 text-sm text-muted-foreground"
      >
        {status ||
          (library.error && (
            <>
              {library.error.message} <SupportContact />
            </>
          )) ||
          (active
            ? ""
            : "原稿を選んで執筆をはじめましょう。変更は「保存」（Ctrl+S / ⌘S）で反映されます。")}
        {undoable() && (
          <Button
            variant="link"
            size="sm"
            className="ml-2 h-auto p-0 align-baseline"
            disabled={busy}
            onClick={undoWriting}
          >
            <Undo2 />
            元に戻す
          </Button>
        )}
      </output>

      {dashboard && (
        <Dashboard
          library={library.data}
          disabled={busy}
          onSelect={onSelect}
          onPrefetch={prefetch}
        />
      )}
      <div
        className={
          dashboard
            ? "hidden"
            : "workspace-grid grid flex-1 gap-5 p-5 " +
              (sidePreview
                ? "with-side-preview" + (book ? "" : " no-sidebar")
                : book
                  ? "lg:grid-cols-[15rem_minmax(0,1fr)]"
                  : "")
        }
      >
        {book &&
          (desktopLayout ? (
            <aside
              id="manuscript-sidebar"
              className="manuscript-sidebar flex min-w-0 flex-col gap-4 rounded-lg border p-4"
            >
              <h1 className="text-base font-semibold break-words">{bookTitle}</h1>
              {sidebarBody}
            </aside>
          ) : (
            <Dialog open={outlineOpen} onOpenChange={setOutlineOpen}>
              <DialogContent className="top-0 left-0 flex h-svh w-[min(22rem,90vw)] max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-y-auto rounded-none rounded-r-xl p-4 sm:max-w-none data-open:slide-in-from-left data-open:zoom-in-100 data-closed:slide-out-to-left data-closed:zoom-out-100">
                <DialogHeader className="pr-10">
                  <DialogTitle className="text-base font-semibold break-words">
                    {bookTitle}
                  </DialogTitle>
                  <DialogDescription>チャプターを選ぶか、本の設定を開きます。</DialogDescription>
                </DialogHeader>
                <div
                  id="manuscript-sidebar"
                  className="manuscript-sidebar flex min-w-0 flex-col gap-4"
                >
                  {sidebarBody}
                </div>
              </DialogContent>
            </Dialog>
          ))}

        <main className="editor-column flex min-w-0 flex-col gap-3">
          <div className="pane-heading">
            <h2>執筆</h2>
          </div>
          <div className="editor-surface">
            {print.current.visible && (
              <Collapsible
                id="print-options"
                className="rounded-lg border bg-background"
                open={printOpen}
                onOpenChange={setPrintOpen}
              >
                <CollapsibleTrigger
                  render={<Button variant="ghost" className="w-full justify-start" />}
                >
                  <Settings2 />
                  紙の本の設定（Zennの設定と分けて保存）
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
                    key={active + ":print:" + printRev}
                    onChange={(event) => {
                      print.current.value = event.target.value;
                    }}
                    onBlur={() => setDesignRev((rev) => rev + 1)}
                  />
                  <PrintDesign
                    key={active + ":design:" + designRev}
                    slug={bookOf(active)}
                    online={!!library.data?.online}
                    disabled={busy || library.data?.pdf === false}
                    getSource={() => print.current.value}
                    setSource={(value) => {
                      print.current.value = value;
                      setPrintRev((rev) => rev + 1);
                    }}
                  />
                </CollapsibleContent>
              </Collapsible>
            )}

            <div className="editor-tools flex flex-wrap items-center gap-2">
              <Tabs
                value={mode}
                onValueChange={(next) => {
                  if (next === "visual" || next === "source") void run(() => show(next));
                }}
              >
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
                disabled={busy || !markdown}
                aria-disabled={!lintAvailable || undefined}
                className={lintAvailable ? undefined : "text-muted-foreground"}
                onClick={() => {
                  const current = session.current;
                  if (!lintAvailable) {
                    // A disabled button could not explain itself; this one says how to enable it.
                    setStatus(
                      "原稿チェックを使うには、原稿リポジトリの package.json に textlint か markdownlint を追加してください",
                    );
                    return;
                  }
                  if (current?.markdown)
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
                  setStatus(
                    "指摘の箇所に移動しました。「原稿チェック」から続きの指摘を確認できます",
                  );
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
                action={savePending.action}
                autoFixed={savePending.autoFixed}
                enabled={lint}
                online={library.data?.online === true}
                onClose={() => setSavePending(null)}
                onSave={saveChecked}
                onApply={(task, suggestion, options) => {
                  applyWriting(savePending, task, suggestion);
                  // One review fix keeps the check open, on the updated text, for the next one.
                  setSavePending(
                    options?.finding
                      ? { ...savePending, source: savePending.session.current() }
                      : null,
                  );
                }}
              />
            )}

            {writing && (
              <WritingAssist
                online={library.data?.online === true}
                body={splitManuscript(writing.source).body}
                onClose={() => setWriting(null)}
                onApply={(task, suggestion, options) => {
                  applyWriting(writing, task, suggestion);
                  // One review fix keeps the dialog open, on the updated text, for the next one.
                  setWriting(
                    options?.finding
                      ? { session: writing.session, source: writing.session.current() }
                      : null,
                  );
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
                  <CollapsibleTrigger
                    render={<Button variant="ghost" className="w-full justify-start" />}
                  >
                    タイトル・公開設定（YAMLヘッダー）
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
                {editorWanted && (
                  <LazyVditorEditor
                    disabled={busy || !markdown || !active}
                    onReady={onEditorReady}
                    onInput={edited}
                    onInputReported={editReported}
                    describePreserved={describePreserved}
                    onEditPreserved={editPreserved}
                  />
                )}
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
                onKeyDown={(event) => {
                  const mark = wrapMarkFor(event.nativeEvent);
                  if (mark && wrapTextareaSelection(event.currentTarget, mark)) {
                    event.preventDefault();
                  }
                }}
                onChange={(event) => {
                  session.current?.setSource(event.target.value);
                  setSource(event.target.value);
                  setStatus("");
                }}
              />
            </div>
          </div>
        </main>
        {sidePreview && (
          <section className="flex min-w-0 flex-col gap-3" aria-labelledby="side-preview-heading">
            <div className="pane-heading">
              <h2 id="side-preview-heading">
                {pdfInSide ? "技術書典向け 本文PDF" : "Zennプレビュー"}
              </h2>
            </div>
            <div className="side-preview-surface flex flex-col overflow-hidden rounded-lg border bg-card">
              {pdfInSide ? (
                <>
                  {preview?.kind === "pdf-loading" ? (
                    <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
                      組版中…
                    </p>
                  ) : (
                    <>
                      {previewFrame}
                      {pdfError}
                      <div className="shrink-0 p-3">
                        {pdfDownload}
                        {pdfSettings}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <LiveZennPreview
                  key={active}
                  id={active}
                  source={previewSource}
                  sourceError={previewSourceError}
                  online={!!library.data?.online}
                  zennUrl={library.data?.zenn ?? ""}
                />
              )}
            </div>
          </section>
        )}
      </div>
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) clearPreview();
        }}
      >
        <DialogContent className="preview-modal">
          <DialogHeader className="pr-8">
            <DialogTitle>
              {preview?.kind === "zenn" ? "Zennプレビュー" : "技術書典向け 本文PDF"}
            </DialogTitle>
            <DialogDescription>{active} の仕上がりを確認します。</DialogDescription>
          </DialogHeader>
          {preview?.kind === "zenn" && preview.book && (
            <BookPreviewNavigation
              book={preview.book}
              chapter={preview.chapter ?? 0}
              depth={preview.book.tocDepth ?? 2}
              busy={busy}
              onChapter={(index) => void run(() => previewChapter(index))}
              onDepth={(depth) => void run(() => previewTocDepth(depth))}
            />
          )}
          {!pdfInSide && pdfError}
          {!pdfInSide && previewFrame}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-3xl text-sm text-muted-foreground">
              {preview?.kind === "pdf"
                ? "PDFはcover.pngまたはcover.jpegを表紙に使います。表紙画像がなければ扉を生成します。目次・本文・奥付を含みます。背幅・塗り足しなど、印刷所の入稿仕様は別途調整してください。"
                : preview?.kind === "error"
                  ? "原稿は保存済みです。設定を直してから、もう一度「技術書典向けPDF」を押してください。"
                  : "表示を確認したら、閉じて執筆に戻れます。"}
            </p>
            <div className="ml-auto flex gap-2">
              {!pdfInSide && pdfSettings}
              {!pdfInSide && pdfDownload}
              <DialogClose render={<Button variant="outline" />}>閉じて執筆に戻る</DialogClose>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
