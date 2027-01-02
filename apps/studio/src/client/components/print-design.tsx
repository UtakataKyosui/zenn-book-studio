import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { PdfFrame } from "@/components/pdf-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useWorkspaceApi } from "@/lib/workspace-api";
import {
  applyDesignForm,
  deletePreset,
  emptyDesignForm,
  fieldChoices,
  fieldKind,
  inheritedValue,
  isDesignTheme,
  presetDesign,
  presetNamePattern,
  printPresetsId,
  readDesignForm,
  readPresets,
  savePreset,
  validateDesignForm,
  type DesignField,
  type DesignForm,
} from "@/lib/print-design";

const choiceLabels: Record<string, Record<string, string>> = {
  theme: {
    default: "default（標準）",
    compact: "compact（ページ数を抑える）",
    readable: "readable（ゆったり読みやすく）",
    technical: "technical（技術書向け）",
    elegant: "elegant（文芸書風の落ち着いた紙面）",
    modern: "modern（色を生かした軽快な紙面）",
  },
  pageNumbering: { "1": "1", "- 1 -": "- 1 -", "1 / 1": "1 / 総ページ数", none: "なし" },
  chapterStyle: {
    plain: "タイトルのみ",
    label: "「第N章」と罫線",
    band: "色帯",
    centered: "中央寄せと飾り罫",
  },
  sectionStyle: { plain: "装飾なし", underline: "下線", bar: "左線", band: "色付きの帯" },
  quoteStyle: { plain: "標準", bar: "左線", box: "背景つきの囲み" },
  tableStyle: { grid: "格子", rules: "横罫だけ", striped: "見出し行の塗りと縞模様" },
  titlePage: { simple: "シンプル", framed: "二重の枠", band: "上部の色帯" },
  flag: { true: "する", false: "しない" },
};

function choiceLabel(field: DesignField, value: string) {
  return choiceLabels[fieldKind(field) === "flag" ? "flag" : field]?.[value] ?? value;
}

const groups: { title: string; fields: { field: DesignField; label: string }[] }[] = [
  {
    title: "紙面",
    fields: [
      { field: "marginX", label: "左右の余白" },
      { field: "marginY", label: "上下の余白" },
      { field: "fontSize", label: "本文サイズ" },
      { field: "leading", label: "行間" },
      { field: "indent", label: "段落の字下げ" },
      { field: "paragraphSpacing", label: "段落の間隔" },
      { field: "pageNumbering", label: "ページ番号" },
      { field: "runningHead", label: "柱（ページ上部の書名・章名）" },
      { field: "titlePage", label: "扉のデザイン（表紙画像がないとき）" },
    ],
  },
  {
    title: "見出し",
    fields: [
      { field: "chapterStyle", label: "章タイトルの形" },
      { field: "sectionStyle", label: "節見出しの装飾" },
      { field: "h1", label: "章タイトルのサイズ" },
      { field: "h2", label: "見出し（#）のサイズ" },
      { field: "h3", label: "見出し（##）のサイズ" },
      { field: "headingUnderline", label: "見出しの下線（装飾なしのとき）" },
    ],
  },
  {
    title: "色と装飾",
    fields: [
      { field: "accentColor", label: "アクセント色" },
      { field: "linkColor", label: "リンクの色" },
      { field: "quoteStyle", label: "引用" },
      { field: "tableStyle", label: "表" },
    ],
  },
  {
    title: "コード",
    fields: [
      { field: "codeBackground", label: "コードブロックの背景色" },
      { field: "codeInlineBackground", label: "インラインコードの背景色" },
      { field: "codeFontSize", label: "コードの文字サイズ" },
      { field: "codeLeftBorder", label: "左ボーダー" },
      { field: "codeLineNumbers", label: "行番号" },
    ],
  },
];

const colorPattern = /^#[0-9a-fA-F]{6}$/;

type Preview =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; url: string }
  | { state: "error"; message: string };

/**
 * Edits print.yaml's `design` and typesets the start of the first chapter from the unsaved text.
 * `getSource` / `setSource` read and write the editor's print.yaml text; saving is done by the editor.
 */
export function PrintDesign({
  slug,
  online,
  disabled,
  getSource,
  setSource,
}: {
  slug: string;
  online: boolean;
  disabled: boolean;
  getSource: () => string;
  setSource: (source: string) => void;
}) {
  const [form, setForm] = useState<DesignForm>(() => readDesignForm(getSource()));
  const [preview, setPreview] = useState<Preview>({ state: "idle" });
  const [presetName, setPresetName] = useState("");
  const [presetLabel, setPresetLabel] = useState("");
  const [presetStatus, setPresetStatus] = useState<{ error: boolean; message: string } | null>(
    null,
  );
  const [savingPreset, setSavingPreset] = useState(false);
  const queryClient = useQueryClient();
  const api = useWorkspaceApi();
  // A missing file reads as no presets; saving it then creates the file.
  const presetsFile = useQuery({
    queryKey: ["print-presets", api.workspace],
    queryFn: () =>
      api
        .read(printPresetsId)
        .then((source) => ({ source, original: source as string | null }))
        .catch(() => ({ source: "", original: null })),
  });
  const { presets, error: presetsError } = readPresets(presetsFile.data?.source ?? "");
  const errors = validateDesignForm(form);
  if (
    !errors.theme &&
    form.theme &&
    !isDesignTheme(form.theme) &&
    presetsFile.isSuccess &&
    !presets.has(form.theme)
  )
    errors.theme = `「${form.theme}」は作成したプリセットにありません`;
  const invalid = Object.keys(errors).length > 0;
  const userTheme = form.theme && presets.has(form.theme) ? form.theme : "";

  const url = preview.state === "ready" ? preview.url : undefined;
  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url);
  }, [url]);

  function change(field: DesignField, value: string) {
    const next = { ...form, [field]: value };
    setForm(next);
    if (Object.keys(validateDesignForm(next)).length) return;
    try {
      setSource(applyDesignForm(getSource(), next));
    } catch {
      // print.yaml itself is unreadable; the raw editor shows the problem.
    }
  }

  async function show() {
    setPreview({ state: "loading" });
    try {
      const blob = await api.bookPdf(slug, online, { print: getSource() });
      setPreview({ state: "ready", url: URL.createObjectURL(blob) });
    } catch (error) {
      setPreview({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function replaceForm(next: DesignForm) {
    setForm(next);
    try {
      setSource(applyDesignForm(getSource(), next));
    } catch {
      // print.yaml itself is unreadable; the raw editor shows the problem.
    }
  }

  async function writePresets(update: (source: string) => string, done: string) {
    setSavingPreset(true);
    setPresetStatus(null);
    try {
      const file = presetsFile.data ?? { source: "", original: null };
      const next = update(file.source);
      await api.write(printPresetsId, next, file.original);
      // Like the editor's save, the written text is the next save's original; GitHub may still serve the old tree.
      queryClient.setQueryData(["print-presets", api.workspace], { source: next, original: next });
      setPresetStatus({ error: false, message: done });
      return true;
    } catch (error) {
      setPresetStatus({
        error: true,
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      setSavingPreset(false);
    }
  }

  /** Saves the current settings as a preset and switches this book to it. */
  async function saveAsPreset() {
    const name = presetName.trim();
    if (
      presets.has(name) &&
      !window.confirm(`プリセット「${name}」を現在の設定で上書きします。よろしいですか？`)
    )
      return;
    const design = presetDesign(form, presets);
    const saved = await writePresets(
      (source) => savePreset(source, name, presetLabel, design),
      `プリセット「${name}」を ${printPresetsId} に保存しました。この本は「${name}」を使います（print.yaml は「保存」で確定します）`,
    );
    if (!saved) return;
    replaceForm({ ...emptyDesignForm, theme: name });
    setPresetName("");
    setPresetLabel("");
  }

  async function removePreset(name: string) {
    if (
      !window.confirm(
        `プリセット「${name}」を削除します。ほかの本がこのプリセットを使っている場合、その本のPDFは組版できなくなります。よろしいですか？`,
      )
    )
      return;
    const deleted = await writePresets(
      (source) => deletePreset(source, name),
      `プリセット「${name}」を削除しました`,
    );
    if (deleted) replaceForm({ ...form, theme: "" });
  }

  /** The value an empty field falls back to, shown so the user knows what "not set" means. */
  function inherited(field: DesignField) {
    const value = inheritedValue(form.theme, field, presets);
    return value === undefined ? undefined : choiceLabel(field, value);
  }

  function renderControl(field: DesignField, label: string) {
    const kind = fieldKind(field);
    const fallback = inherited(field);
    if (kind === "choice" || kind === "flag")
      return (
        <select
          id={"design-" + field}
          className="native-select w-full"
          value={form[field]}
          aria-invalid={!!errors[field]}
          onChange={(event) => change(field, event.currentTarget.value)}
        >
          <option value="">{fallback ? `指定しない（${fallback}）` : "指定しない"}</option>
          {fieldChoices(field).map((value) => (
            <option key={value} value={value}>
              {choiceLabel(field, value)}
            </option>
          ))}
        </select>
      );
    if (kind === "color")
      return (
        <div className="flex items-center gap-2">
          <input
            id={"design-" + field}
            type="color"
            aria-label={label}
            className="h-9 w-12 shrink-0 cursor-pointer rounded border bg-background"
            value={
              colorPattern.test(form[field])
                ? form[field]
                : fallback && colorPattern.test(fallback)
                  ? fallback
                  : "#000000"
            }
            onChange={(event) => change(field, event.currentTarget.value)}
          />
          <Input
            id={"design-" + field + "-text"}
            aria-label={label + "（#rrggbb）"}
            value={form[field]}
            placeholder={fallback ?? "#336699"}
            aria-invalid={!!errors[field]}
            onChange={(event) => change(field, event.currentTarget.value)}
          />
        </div>
      );
    return (
      <Input
        id={"design-" + field}
        value={form[field]}
        placeholder={fallback ? "未指定: " + fallback : "例: 9pt"}
        aria-invalid={!!errors[field]}
        onChange={(event) => change(field, event.currentTarget.value)}
      />
    );
  }

  return (
    <fieldset id="print-design" className="grid gap-3 rounded-md border p-3" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold">PDFデザイン</legend>
      <p className="text-sm text-muted-foreground">
        空欄の項目はプリセット（または標準）の値になります。保存すると print.yaml の design
        に書き込みます。
      </p>
      <div className="grid gap-2">
        <Label htmlFor="design-theme">プリセット</Label>
        <select
          id="design-theme"
          className="native-select w-full"
          value={form.theme}
          onChange={(event) => change("theme", event.currentTarget.value)}
        >
          <option value="">指定しない</option>
          <optgroup label="組み込み">
            {fieldChoices("theme").map((theme) => (
              <option key={theme} value={theme}>
                {choiceLabel("theme", theme)}
              </option>
            ))}
          </optgroup>
          {presets.size > 0 && (
            <optgroup label="作成したプリセット">
              {[...presets].map(([name, preset]) => (
                <option key={name} value={name}>
                  {preset.label === name ? name : `${preset.label}（${name}）`}
                </option>
              ))}
            </optgroup>
          )}
          {form.theme && !isDesignTheme(form.theme) && !presets.has(form.theme) && (
            <option value={form.theme}>{form.theme}（見つかりません）</option>
          )}
        </select>
        {errors.theme && <p className="text-sm text-destructive">{errors.theme}</p>}
        {presetsError && (
          <p className="text-sm text-destructive">
            {printPresetsId} を読み取れません: {presetsError}
          </p>
        )}
      </div>
      {groups.map((group) => (
        <section key={group.title} className="grid gap-2">
          <h3 className="border-b pb-1 text-sm font-semibold">{group.title}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.fields.map(({ field, label }) => (
              <div key={field} className="grid content-start gap-1">
                <Label htmlFor={"design-" + field}>{label}</Label>
                {renderControl(field, label)}
                {errors[field] && <p className="text-sm text-destructive">{errors[field]}</p>}
              </div>
            ))}
          </div>
        </section>
      ))}
      <section className="grid gap-2 rounded-md bg-muted/40 p-3" aria-label="プリセットの作成">
        <h3 className="text-sm font-semibold">現在の設定をプリセットとして保存</h3>
        <p className="text-sm text-muted-foreground">
          選んだプリセットと入力した項目をまとめて {printPresetsId}{" "}
          に保存し、ほかの本でも選べるようにします。
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1">
            <Label htmlFor="design-preset-name">プリセット名（英小文字・数字・ハイフン）</Label>
            <Input
              id="design-preset-name"
              value={presetName}
              placeholder="my-book"
              aria-invalid={!!presetName && !presetNamePattern.test(presetName.trim())}
              onChange={(event) => setPresetName(event.currentTarget.value)}
            />
            {presetName.trim() && isDesignTheme(presetName.trim()) && (
              <p className="text-sm text-destructive">組み込みのプリセットと同じ名前は使えません</p>
            )}
          </div>
          <div className="grid gap-1">
            <Label htmlFor="design-preset-label">表示名（任意）</Label>
            <Input
              id="design-preset-label"
              value={presetLabel}
              placeholder="自分用の技術書"
              onChange={(event) => setPresetLabel(event.currentTarget.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            id="design-preset-save"
            type="button"
            size="sm"
            disabled={
              invalid ||
              savingPreset ||
              !presetsFile.isSuccess ||
              !!presetsError ||
              !presetNamePattern.test(presetName.trim()) ||
              isDesignTheme(presetName.trim())
            }
            onClick={() => void saveAsPreset()}
          >
            {presets.has(presetName.trim()) ? "上書き保存" : "プリセットを保存"}
          </Button>
          {userTheme && (
            <Button
              id="design-preset-delete"
              type="button"
              size="sm"
              variant="outline"
              disabled={savingPreset || !!presetsError}
              onClick={() => void removePreset(userTheme)}
            >
              プリセット「{userTheme}」を削除
            </Button>
          )}
        </div>
        {presetStatus && (
          <p
            role={presetStatus.error ? "alert" : "status"}
            className={
              "text-sm " + (presetStatus.error ? "text-destructive" : "text-muted-foreground")
            }
          >
            {presetStatus.message}
          </p>
        )}
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          id="design-preview"
          type="button"
          size="sm"
          variant="outline"
          disabled={invalid || preview.state === "loading"}
          onClick={() => void show()}
        >
          {preview.state === "loading" ? "組版中…" : "デザインをプレビュー"}
        </Button>
        <span className="text-sm text-muted-foreground">
          保存せずに、最初の章の冒頭だけを組版して確認できます。
        </span>
      </div>
      {preview.state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {preview.message}
        </p>
      )}
      {preview.state === "ready" && (
        <PdfFrame
          id="design-preview-frame"
          title="PDFデザインのプレビュー"
          url={preview.url}
          name="design-preview.pdf"
          className="h-[28rem] w-full rounded-md border bg-background"
        />
      )}
    </fieldset>
  );
}
