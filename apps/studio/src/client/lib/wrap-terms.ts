const wordCharacter = /[A-Za-z0-9_]/;

export interface TermMatch {
  start: number;
  term: string;
}

/**
 * Where each term occurs in `text`, left to right without overlaps. The longest term wins when
 * several start at the same place. A term that begins or ends with a letter or digit is not
 * matched inside a longer word, so "Agentic Coding" leaves "Agentic Codings" alone.
 */
export function findTerms(text: string, terms: string[]): TermMatch[] {
  const longestFirst = [...terms].sort((a, b) => b.length - a.length);
  const found: TermMatch[] = [];
  for (let at = 0; at < text.length;) {
    const term = longestFirst.find((candidate) => {
      if (!text.startsWith(candidate, at)) return false;
      const before = text[at - 1];
      const after = text[at + candidate.length];
      if (before !== undefined && wordCharacter.test(candidate[0]) && wordCharacter.test(before))
        return false;
      return !(
        after !== undefined &&
        wordCharacter.test(candidate[candidate.length - 1]) &&
        wordCharacter.test(after)
      );
    });
    if (term) {
      found.push({ start: at, term });
      at += term.length;
    } else at++;
  }
  return found;
}

export interface RuleContext {
  Syntax: { Str: string };
  RuleError: new (message: string, options: { padding: unknown; fix: unknown }) => unknown;
  report: (node: unknown, error: unknown) => void;
  fixer: { replaceTextRange: (range: [number, number], text: string) => unknown };
  locator: { range: (range: [number, number]) => unknown };
  /** The text of a node, or of the whole document without an argument. */
  getSource: (node?: unknown) => string;
}

export interface StrNode {
  value: string;
  range: [number, number];
}

/** The opening line of a Zenn details block, whose rest is the block's title. */
const detailsTitleLine = /^:{3,}\s*details(?:\s|$)/;

/** Whether the character at `index` of the document is on the title line of a `:::details` block. */
function isDetailsTitle(document: string, index: number) {
  const lineStart = document.lastIndexOf("\n", index - 1) + 1;
  const lineEnd = document.indexOf("\n", index);
  return detailsTitleLine.test(document.slice(lineStart, lineEnd === -1 ? undefined : lineEnd));
}

export const wrapTermsRuleId = "wrap-terms";

/**
 * A textlint rule whose only job is its fix: it puts the writer's terms between backticks. It runs
 * on text nodes, so code, front matter and terms that are already in code are never touched. The
 * title of a `:::details` block is left as it is.
 */
export function wrapTermsRule(terms: string[]) {
  const reporter = (context: RuleContext) => {
    const { Syntax, RuleError, report, fixer, locator, getSource } = context;
    return {
      [Syntax.Str](node: StrNode) {
        // Escapes and entities make the source differ from the text; offsets would not line up.
        if (getSource(node) !== node.value) return;
        const document = getSource();
        for (const { start, term } of findTerms(node.value, terms)) {
          // A details title is shown as plain text in the summary line, so a term there stays as typed.
          // One text node can hold several lines, so each match is checked on its own line.
          if (isDetailsTitle(document, node.range[0] + start)) continue;
          const end = start + term.length;
          report(
            node,
            new RuleError(`「${term}」をインラインコードで囲みます`, {
              padding: locator.range([start, end]),
              // Ranges are relative to the node, like `padding`.
              fix: fixer.replaceTextRange([start, end], "`" + term + "`"),
            }),
          );
        }
      },
    };
  };
  // textlint only applies fixes from rules that name a fixer.
  return { linter: reporter, fixer: reporter };
}
