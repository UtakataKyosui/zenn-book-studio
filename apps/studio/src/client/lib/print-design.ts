import {
  designChoices,
  designDefaults,
  designThemes,
  isDesignTheme,
  parseDesign,
  parsePresets,
  presetNamePattern,
  printPresetsId,
  resolveDesign,
  type UserPresets,
} from "@utakatakyosui/zenn-book-core/browser";
import { isScalar, parse, parseDocument } from "yaml";

type FieldKind = "length" | "color" | "choice" | "flag";

/** print.yaml `design` keys the form edits, with their YAML path and value kind. */
const definitions = {
  theme: { path: ["theme"], kind: "choice" },
  marginX: { path: ["margin", "x"], kind: "length" },
  marginY: { path: ["margin", "y"], kind: "length" },
  fontSize: { path: ["fontSize"], kind: "length" },
  leading: { path: ["leading"], kind: "length" },
  indent: { path: ["indent"], kind: "length" },
  paragraphSpacing: { path: ["paragraphSpacing"], kind: "length" },
  pageNumbering: { path: ["pageNumbering"], kind: "choice" },
  runningHead: { path: ["runningHead"], kind: "flag" },
  titlePage: { path: ["titlePage"], kind: "choice" },
  h1: { path: ["headings", "h1"], kind: "length" },
  h2: { path: ["headings", "h2"], kind: "length" },
  h3: { path: ["headings", "h3"], kind: "length" },
  chapterStyle: { path: ["chapterStyle"], kind: "choice" },
  sectionStyle: { path: ["sectionStyle"], kind: "choice" },
  headingUnderline: { path: ["headingUnderline"], kind: "flag" },
  accentColor: { path: ["accentColor"], kind: "color" },
  linkColor: { path: ["linkColor"], kind: "color" },
  quoteStyle: { path: ["quoteStyle"], kind: "choice" },
  tableStyle: { path: ["tableStyle"], kind: "choice" },
  codeBackground: { path: ["code", "background"], kind: "color" },
  codeInlineBackground: { path: ["code", "inlineBackground"], kind: "color" },
  codeFontSize: { path: ["code", "fontSize"], kind: "length" },
  codeLeftBorder: { path: ["code", "leftBorder"], kind: "flag" },
  codeLineNumbers: { path: ["code", "lineNumbers"], kind: "flag" },
} satisfies Record<string, { path: string[]; kind: FieldKind }>;

export type DesignField = keyof typeof definitions;

/**
 * The form values. An empty string means "not set" (the preset or default applies).
 * Flags are "true" / "false" so that a preset's `true` can be turned off.
 */
export type DesignForm = Record<DesignField, string>;

const fields = Object.keys(definitions) as DesignField[];

export const emptyDesignForm = Object.fromEntries(fields.map((f) => [f, ""])) as DesignForm;

export function fieldKind(field: DesignField): FieldKind {
  return definitions[field].kind;
}

/** Selectable values of a choice field, in display order. */
export function fieldChoices(field: DesignField): readonly string[] {
  if (field === "theme") return designThemes;
  if (fieldKind(field) === "flag") return ["true", "false"];
  return designChoices[field as keyof typeof designChoices] ?? [];
}

function lookup(source: unknown, path: string[]): unknown {
  let value = source;
  for (const key of path)
    value =
      value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  return value;
}

/** Reads the form values from print.yaml text. Unreadable or unrelated content yields an empty form. */
export function readDesignForm(source: string): DesignForm {
  let design: unknown;
  try {
    design = (parse(source) as { design?: unknown } | null)?.design;
  } catch {
    return { ...emptyDesignForm };
  }
  const form = { ...emptyDesignForm };
  for (const field of fields) {
    const value = lookup(design, definitions[field].path);
    // A bare `1` (pageNumbering) is a YAML number; booleans become "true" / "false".
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
      form[field] = String(value);
  }
  return form;
}

/** The YAML value written for a form value. */
function yamlValue(field: DesignField, value: string): string | boolean {
  return fieldKind(field) === "flag" ? value === "true" : value;
}

function nest(field: DesignField, value: string) {
  const [first, second] = definitions[field].path;
  const v = yamlValue(field, value);
  return second ? { [first]: { [second]: v } } : { [first]: v };
}

/** Validates each non-empty field with the same rules as the core's print.yaml check. */
export function validateDesignForm(form: DesignForm): Partial<Record<DesignField, string>> {
  const errors: Partial<Record<DesignField, string>> = {};
  for (const field of fields) {
    const value = form[field].trim();
    if (!value) continue;
    if (fieldKind(field) === "flag" && value !== "true" && value !== "false") {
      errors[field] = "true / false で指定してください";
      continue;
    }
    try {
      parseDesign(nest(field, value));
    } catch (error) {
      errors[field] = (error instanceof Error ? error.message : String(error)).replace(
        /^print\.yaml の design\.\w+(\.\w+)? は/,
        "",
      );
    }
  }
  return errors;
}

/** The value an empty field falls back to: the selected preset's, else the built-in one. */
export function inheritedValue(
  theme: string,
  field: DesignField,
  presets?: UserPresets,
): string | undefined {
  if (field === "theme") return undefined;
  const { path } = definitions[field];
  let resolved: unknown = {};
  try {
    resolved = resolveDesign(theme ? { theme } : {}, presets);
  } catch {
    // An unknown preset falls back to the built-in values; the theme field shows the error.
  }
  const value = lookup(resolved, path) ?? lookup(designDefaults, path);
  return value === undefined ? undefined : String(value);
}

export { designThemes, isDesignTheme, presetNamePattern, printPresetsId, type UserPresets };

/** The presets in `.zenn-studio/print-presets.yaml`; an unreadable file is reported, not thrown. */
export function readPresets(source: string): { presets: UserPresets; error?: string } {
  try {
    return { presets: parsePresets(source) };
  } catch (error) {
    return { presets: new Map(), error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The design a new preset saves: the set form fields laid over the selected preset. A user preset
 * cannot start from another user preset, so its own values are copied and its built-in base is kept.
 */
export function presetDesign(form: DesignForm, presets: UserPresets): Record<string, unknown> {
  const base =
    form.theme && !isDesignTheme(form.theme) ? presets.get(form.theme)?.design : undefined;
  const design = structuredClone(base ?? {}) as Record<string, unknown>;
  if (form.theme && isDesignTheme(form.theme)) design.theme = form.theme;
  for (const field of fields) {
    const value = form[field].trim();
    if (field === "theme" || !value) continue;
    const [first, second] = definitions[field].path;
    if (second)
      design[first] = {
        ...(design[first] as object | undefined),
        [second]: yamlValue(field, value),
      };
    else design[first] = yamlValue(field, value);
  }
  return design;
}

/** Adds or replaces a preset in the presets file text, keeping its other presets and comments. */
export function savePreset(
  source: string,
  name: string,
  label: string,
  design: Record<string, unknown>,
): string {
  if (!presetNamePattern.test(name))
    throw Error("プリセット名は英小文字・数字・ハイフンの40文字以内で指定してください");
  if (isDesignTheme(name)) throw Error("組み込みのプリセットと同じ名前は使えません");
  const document = parseDocument(source);
  if (document.errors.length)
    throw Error(printPresetsId + " を読み取れないため、プリセットを保存できません");
  if (document.contents === null) document.contents = document.createNode({}) as never;
  const presets = document.get("presets", true);
  if (isScalar(presets) && presets.value === null) document.delete("presets");
  document.setIn(
    ["presets", name],
    document.createNode({ ...(label.trim() && { label: label.trim() }), design }),
  );
  const next = document.toString();
  parsePresets(next);
  return next;
}

/** Removes a preset from the presets file text. */
export function deletePreset(source: string, name: string): string {
  const document = parseDocument(source);
  if (document.errors.length)
    throw Error(printPresetsId + " を読み取れないため、プリセットを削除できません");
  document.deleteIn(["presets", name]);
  return document.toString();
}

function isEmptyMap(node: unknown) {
  return !!node && typeof node === "object" && "items" in node && !(node.items as unknown[]).length;
}

const nestedKeys = [
  ...new Set(
    fields
      .map((f) => definitions[f].path)
      .filter((p) => p.length > 1)
      .map((p) => p[0]),
  ),
];

/**
 * Rewrites only the managed `design` fields of print.yaml, keeping every other key and the comments.
 * Empty fields are removed, and an emptied `design` (or nested map) is dropped.
 */
export function applyDesignForm(source: string, form: DesignForm): string {
  const errors = validateDesignForm(form);
  if (Object.keys(errors).length) throw Error("PDFデザインの設定が正しくありません");
  const document = parseDocument(source);
  if (document.errors.length)
    throw Error("print.yaml を読み取れないため、デザインを書き換えられません");
  if (document.contents === null) document.contents = document.createNode({}) as never;
  if (!document.contents || !("items" in document.contents))
    throw Error("print.yaml の形式が正しくありません");
  // `design:` with no value (null) cannot take children, so replace it.
  const current = document.get("design", true);
  if (isScalar(current) && current.value === null) document.delete("design");
  for (const field of fields) {
    const value = form[field].trim();
    const path = ["design", ...definitions[field].path];
    if (value) document.setIn(path, yamlValue(field, value));
    else if (document.hasIn(path)) document.deleteIn(path);
  }
  for (const key of nestedKeys)
    if (isEmptyMap(document.getIn(["design", key]))) document.deleteIn(["design", key]);
  if (isEmptyMap(document.get("design"))) document.delete("design");
  return document.toString();
}
