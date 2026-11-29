/** Where a manuscript repository keeps its style guide for writing assist. */
export const styleGuidePath = ".zenn-studio/style.md";
/** Characters of the style guide added to the instructions; the rest is dropped. */
export const styleGuideLimit = 4_000;
/** Larger files are rejected before they are read. */
export const maxStyleGuideBytes = 1024 * 1024;

export const styleGuideTooLarge = "スタイルガイドが大きすぎます。1 MB 以下にしてください";
export const styleGuideLink = "スタイルガイドにリンクは使えません";
export const styleGuideEncoding = "スタイルガイドを UTF-8 で保存してください";

export interface StyleGuide {
  text: string;
  /** Characters in the file, before truncation. */
  length: number;
  truncated: boolean;
}

/** The style guide capped at {@link styleGuideLimit} characters, or null when it is empty. */
export function styleGuide(bytes: Uint8Array): StyleGuide | null {
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error(styleGuideEncoding);
  }
  // Code points, so a surrogate pair is never split.
  const characters = Array.from(source.replaceAll("\r\n", "\n").trim());
  if (!characters.length) return null;
  return {
    text: characters.slice(0, styleGuideLimit).join(""),
    length: characters.length,
    truncated: characters.length > styleGuideLimit,
  };
}

export const styleGuideStatus = (guide: StyleGuide | null) => ({
  available: !!guide,
  length: guide?.length ?? 0,
  truncated: guide?.truncated ?? false,
});
