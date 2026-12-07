import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import {
  applyDesignForm,
  designThemes,
  readDesignForm,
  validateDesignForm,
  type DesignField,
  type DesignForm,
} from "@/lib/print-design";

const themeLabels: Record<string, string> = {
  default: "default（標準）",
  compact: "compact（ページ数を抑える）",
  readable: "readable（ゆったり読みやすく）",
  technical: "technical（技術書向け）",
};

const textFields: {
  field: Exclude<DesignField, "theme" | "accentColor">;
  label: string;
  hint: string;
}[] = [
  { field: "marginX", label: "左右の余白", hint: "例: 18mm" },
  { field: "marginY", label: "上下の余白", hint: "例: 20mm" },
  { field: "fontSize", label: "本文サイズ", hint: "例: 9pt" },
  { field: "leading", label: "行間", hint: "例: 0.9em" },
];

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
  const errors = validateDesignForm(form);
  const invalid = Object.keys(errors).length > 0;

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
          {designThemes.map((theme) => (
            <option key={theme} value={theme}>
              {themeLabels[theme] ?? theme}
            </option>
          ))}
        </select>
        {errors.theme && <p className="text-sm text-destructive">{errors.theme}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {textFields.map(({ field, label, hint }) => (
          <div key={field} className="grid gap-1">
            <Label htmlFor={"design-" + field}>{label}</Label>
            <Input
              id={"design-" + field}
              value={form[field]}
              placeholder={hint}
              aria-invalid={!!errors[field]}
              onChange={(event) => change(field, event.currentTarget.value)}
            />
            {errors[field] && <p className="text-sm text-destructive">{errors[field]}</p>}
          </div>
        ))}
        <div className="grid gap-1">
          <Label htmlFor="design-accentColor">アクセント色</Label>
          <div className="flex items-center gap-2">
            <input
              id="design-accentColor"
              type="color"
              className="h-9 w-12 cursor-pointer rounded border bg-background"
              value={/^#[0-9a-fA-F]{6}$/.test(form.accentColor) ? form.accentColor : "#000000"}
              onChange={(event) => change("accentColor", event.currentTarget.value)}
            />
            <Input
              id="design-accentColor-text"
              aria-label="アクセント色（#rrggbb）"
              value={form.accentColor}
              placeholder="#336699"
              aria-invalid={!!errors.accentColor}
              onChange={(event) => change("accentColor", event.currentTarget.value)}
            />
          </div>
          {errors.accentColor && <p className="text-sm text-destructive">{errors.accentColor}</p>}
        </div>
      </div>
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
        <iframe
          id="design-preview-frame"
          title="PDFデザインのプレビュー"
          src={preview.url}
          className="h-[28rem] w-full rounded-md border bg-background"
        />
      )}
    </fieldset>
  );
}
