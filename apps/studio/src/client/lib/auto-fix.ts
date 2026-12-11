export interface AutoFixed {
  /** Terms put between backticks. */
  wrapped: number;
  /** Spellings replaced by the one the writer keeps. */
  unified: number;
  /** Lint findings that were fixed. */
  fixed: number;
}

export function describeAutoFix({ wrapped, unified, fixed }: AutoFixed) {
  return [
    unified > 0 && `表記ゆれの統一 ${unified} 件`,
    wrapped > 0 && `語の囲み ${wrapped} 件`,
    fixed > 0 && `Lint の自動修正 ${fixed} 件`,
  ]
    .filter(Boolean)
    .join("・");
}
