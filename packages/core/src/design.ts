import type { PrintDesign } from "./typst.ts";

/** Preset values for `design.theme`. `default` is the built-in look, so it sets nothing. */
const presets = {
  default: {},
  compact: {
    margin: { x: "14mm", y: "16mm" },
    fontSize: "8.5pt",
    leading: "0.8em",
  },
  readable: {
    margin: { x: "22mm", y: "24mm" },
    fontSize: "10pt",
    leading: "1em",
  },
  technical: {
    accentColor: "#1f4e79",
    headingUnderline: true,
    code: { background: "#f5f7fa", leftBorder: true },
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
