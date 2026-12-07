import type { PrintDesign } from "./typst.ts";

/** Allowed values of the enumerated `design` keys, in display order. The first one is the built-in look. */
export const designChoices = {
  pageNumbering: ["1", "- 1 -", "1 / 1", "none"],
  chapterStyle: ["plain", "label", "band", "centered"],
  sectionStyle: ["plain", "underline", "bar", "band"],
  quoteStyle: ["plain", "bar", "box"],
  tableStyle: ["grid", "rules", "striped"],
  titlePage: ["simple", "framed", "band"],
} as const;

export type DesignChoice = keyof typeof designChoices;

/** The built-in values that apply when neither `design` nor its preset sets a key. */
export const designDefaults = {
  margin: { x: "18mm", y: "20mm" },
  fontSize: "9pt",
  leading: "0.9em",
  indent: "1em",
  paragraphSpacing: "1.2em",
  headings: { h1: "18pt", h2: "13pt", h3: "11pt" },
  pageNumbering: "1",
  chapterStyle: "plain",
  sectionStyle: "plain",
  quoteStyle: "plain",
  tableStyle: "grid",
  titlePage: "simple",
  headingUnderline: false,
  runningHead: false,
  code: { leftBorder: false, lineNumbers: false },
} satisfies PrintDesign;

/** Preset values for `design.theme`. `default` is the built-in look, so it sets nothing. */
const presets = {
  default: {},
  compact: {
    margin: { x: "14mm", y: "16mm" },
    fontSize: "8.5pt",
    leading: "0.8em",
    paragraphSpacing: "1em",
    headings: { h1: "16pt", h2: "12pt", h3: "10pt" },
    accentColor: "#3a4a5c",
    chapterStyle: "label",
    sectionStyle: "bar",
    quoteStyle: "bar",
    tableStyle: "rules",
    code: { background: "#f4f5f7", fontSize: "7.5pt" },
  },
  readable: {
    margin: { x: "22mm", y: "24mm" },
    fontSize: "10pt",
    leading: "1em",
    paragraphSpacing: "1.4em",
    headings: { h1: "20pt", h2: "14pt", h3: "11.5pt" },
    accentColor: "#2f5d50",
    linkColor: "#2f5d50",
    chapterStyle: "label",
    sectionStyle: "underline",
    quoteStyle: "bar",
    tableStyle: "rules",
    runningHead: true,
    code: { background: "#f3f6f4" },
  },
  technical: {
    accentColor: "#1f4e79",
    linkColor: "#1f6fb2",
    chapterStyle: "band",
    sectionStyle: "bar",
    quoteStyle: "box",
    tableStyle: "striped",
    titlePage: "band",
    runningHead: true,
    code: {
      background: "#f5f7fa",
      leftBorder: true,
      lineNumbers: true,
      inlineBackground: "#eef2f7",
    },
  },
  elegant: {
    margin: { x: "20mm", y: "24mm" },
    fontSize: "9.5pt",
    leading: "1.05em",
    headings: { h1: "20pt", h2: "13pt", h3: "11pt" },
    accentColor: "#6b1f2a",
    chapterStyle: "centered",
    quoteStyle: "bar",
    tableStyle: "rules",
    titlePage: "framed",
    runningHead: true,
    pageNumbering: "- 1 -",
    code: { background: "#f8f5f2" },
  },
  modern: {
    accentColor: "#0f766e",
    linkColor: "#0f766e",
    headings: { h1: "20pt", h2: "13pt", h3: "11pt" },
    chapterStyle: "band",
    sectionStyle: "band",
    quoteStyle: "box",
    tableStyle: "striped",
    titlePage: "band",
    code: { background: "#f0f7f6", inlineBackground: "#e3f1ef" },
  },
} satisfies Record<string, PrintDesign>;

/** Names accepted by `design.theme`, in display order. */
export const designThemes = Object.keys(presets) as DesignTheme[];

export type DesignTheme = keyof typeof presets;

export function isDesignTheme(name: string): name is DesignTheme {
  return Object.hasOwn(presets, name);
}

/** The preset's values with the explicit `design` fields laid over them. */
export function resolveDesign(design: PrintDesign = {}): PrintDesign {
  const preset: PrintDesign =
    design.theme !== undefined && isDesignTheme(design.theme) ? presets[design.theme] : {};
  return {
    ...preset,
    ...design,
    margin: { ...preset.margin, ...design.margin },
    headings: { ...preset.headings, ...design.headings },
    code: { ...preset.code, ...design.code },
  };
}
