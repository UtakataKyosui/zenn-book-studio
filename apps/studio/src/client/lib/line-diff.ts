export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Cells the LCS table may use; 2,000,000 Uint32 cells stay around 8 MB. */
const maxCells = 2_000_000;

/**
 * Line-by-line differences between two texts. Unchanged lines at both ends are matched first;
 * the rest uses a longest-common-subsequence table only while it stays small, and otherwise
 * reports the middle as removed then added so a long manuscript never stalls the page.
 */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const b = after.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const head = a.slice(0, start).map((text): DiffLine => ({ kind: "same", text }));
  const tail = a.slice(a.length - end).map((text): DiffLine => ({ kind: "same", text }));
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  if ((x.length + 1) * (y.length + 1) > maxCells)
    return [
      ...head,
      ...x.map((text): DiffLine => ({ kind: "removed", text })),
      ...y.map((text): DiffLine => ({ kind: "added", text })),
      ...tail,
    ];
  const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      table[i][j] =
        x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const middle: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      middle.push({ kind: "same", text: x[i++] });
      j++;
    } else if (j < y.length && (i === x.length || table[i][j + 1] >= table[i + 1][j]))
      middle.push({ kind: "added", text: y[j++] });
    else middle.push({ kind: "removed", text: x[i++] });
  }
  return [...head, ...middle, ...tail];
}

/** Unchanged lines, or one run of changed lines the writer can take or leave as a whole. */
export type DiffSegment =
  | { kind: "same"; lines: string[] }
  | { kind: "change"; removed: string[]; added: string[] };

/** The line diff grouped into unchanged stretches and changes, in document order. */
export function diffSegments(before: string, after: string): DiffSegment[] {
  const segments: DiffSegment[] = [];
  for (const line of lineDiff(before, after)) {
    const last = segments.at(-1);
    if (line.kind === "same") {
      if (last?.kind === "same") last.lines.push(line.text);
      else segments.push({ kind: "same", lines: [line.text] });
    } else {
      const change: DiffSegment & { kind: "change" } =
        last?.kind === "change" ? last : { kind: "change", removed: [], added: [] };
      if (change !== last) segments.push(change);
      (line.kind === "added" ? change.added : change.removed).push(line.text);
    }
  }
  return segments;
}

/** The text with each change taken (its added lines) or left (its removed lines). */
export function mergeSegments(segments: DiffSegment[], accepted: readonly boolean[]): string {
  let change = 0;
  return segments
    .flatMap((segment) =>
      segment.kind === "same"
        ? segment.lines
        : accepted[change++]
          ? segment.added
          : segment.removed,
    )
    .join("\n");
}
