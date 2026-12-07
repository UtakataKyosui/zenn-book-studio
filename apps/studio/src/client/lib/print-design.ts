import { designThemes, parseDesign } from "@utakatakyosui/zenn-book-core/browser";
import { isScalar, parse, parseDocument } from "yaml";

/** The print.yaml `design` fields the form edits. An empty string means "not set" (the preset or default applies). */
export interface DesignForm {
  theme: string;
  marginX: string;
  marginY: string;
  fontSize: string;
  leading: string;
  accentColor: string;
}

export type DesignField = keyof DesignForm;

export const emptyDesignForm: DesignForm = {
  theme: "",
  marginX: "",
  marginY: "",
  fontSize: "",
  leading: "",
  accentColor: "",
};

const paths: Record<DesignField, string[]> = {
  theme: ["theme"],
  marginX: ["margin", "x"],
  marginY: ["margin", "y"],
  fontSize: ["fontSize"],
  leading: ["leading"],
  accentColor: ["accentColor"],
};

const fields = Object.keys(paths) as DesignField[];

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
    let value: unknown = design;
    for (const key of paths[field])
      value =
        value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
    if (typeof value === "string") form[field] = value;
  }
  return form;
}

function nest(field: DesignField, value: string) {
  const [first, second] = paths[field];
  return second ? { [first]: { [second]: value } } : { [first]: value };
}

/** Validates each non-empty field with the same rules as the core's print.yaml check. */
export function validateDesignForm(form: DesignForm): Partial<Record<DesignField, string>> {
  const errors: Partial<Record<DesignField, string>> = {};
  for (const field of fields) {
    const value = form[field].trim();
    if (!value) continue;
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

export { designThemes };

function isEmptyMap(node: unknown) {
  return !!node && typeof node === "object" && "items" in node && !(node.items as unknown[]).length;
}

/**
 * Rewrites only the managed `design` fields of print.yaml, keeping every other key, the other design keys
 * (headings and so on) and the comments. Empty fields are removed, and an emptied `design` is dropped.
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
    const path = ["design", ...paths[field]];
    if (value) document.setIn(path, value);
    else if (document.hasIn(path)) document.deleteIn(path);
  }
  const margin = document.getIn(["design", "margin"]);
  if (isEmptyMap(margin)) document.deleteIn(["design", "margin"]);
  const design = document.get("design");
  if (
    design &&
    typeof design === "object" &&
    "items" in design &&
    !(design.items as unknown[]).length
  )
    document.delete("design");
  // A YAML null (`design:`) left by the user is not a design either.
  return document.toString();
}
