import { z } from "zod";
import { WritingReview } from "../shared/writing-assist.ts";
import { WritingGenerationError } from "./writing-errors.ts";

export type WritingReview = z.output<typeof WritingReview>;

/** The schema sent to the model, without the API description. */
export const ReviewOutput = z.object({ findings: WritingReview.shape.findings });

export const unreadableReview = () =>
  new WritingGenerationError("校正結果を読み取れませんでした。もう一度生成してください", 502);

// Line breaks and spacing often differ between a quote and the manuscript.
const normalized = (text: string) => text.replace(/\s+/g, " ").trim();

/** Reads the model's JSON strictly, then drops findings that quote text missing from the body. */
export function quotedFindings(body: string, text: string): WritingReview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw unreadableReview();
  }
  const review = ReviewOutput.safeParse(parsed);
  if (!review.success) throw unreadableReview();
  const manuscript = normalized(body);
  return {
    findings: review.data.findings.filter(({ quote }) => {
      const quoted = normalized(quote);
      return quoted !== "" && manuscript.includes(quoted);
    }),
  };
}

const severities = { high: "高", medium: "中", low: "低" } as const;

/** The findings as Markdown, for clients that read review results as text. */
export function reviewMarkdown({ findings }: WritingReview) {
  if (!findings.length) return "指摘なし";
  return findings
    .map(({ quote, reason, suggestion, severity, needsVerification }, index) =>
      [
        `${index + 1}. **重要度: ${severities[severity]}**${needsVerification ? "（要確認）" : ""}`,
        ...quote.split(/\r?\n/).map((line) => `   > ${line}`),
        `   - 理由: ${reason}`,
        `   - 修正案: ${suggestion}`,
      ].join("\n"),
    )
    .join("\n\n");
}
