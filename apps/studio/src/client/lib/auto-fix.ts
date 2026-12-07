export interface AutoFixed {
  /** Terms put between backticks. */
  wrapped: number;
  /** Lint findings that were fixed. */
  fixed: number;
}

export function describeAutoFix({ wrapped, fixed }: AutoFixed) {
  return [wrapped > 0 && `語の囲み ${wrapped} 件`, fixed > 0 && `Lint の自動修正 ${fixed} 件`]
    .filter(Boolean)
    .join("・");
}
