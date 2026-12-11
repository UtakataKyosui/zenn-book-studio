import { findTerms, type RuleContext, type StrNode } from "./wrap-terms";

/** A spelling the writer wants replaced (`from`) by the one to keep (`to`). */
export interface NotationRule {
  from: string;
  to: string;
}

export const unifyNotationRuleId = "unify-notation";

const arrow = /\s*(?:→|=>|->)\s*/;

/**
 * Rules from the settings text: one `揺れ → 正` per line (`->` and `=>` also work). Lines without an
 * arrow, with an empty side, with a backtick, or that map a spelling to itself are dropped. When a
 * spelling appears twice, the first line wins.
 */
export function parseNotationRules(text: string): NotationRule[] {
  const rules = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const [from, to, ...rest] = line.trim().split(arrow);
    if (!from || !to || rest.length > 0 || from === to || `${from}${to}`.includes("`")) continue;
    if (!rules.has(from)) rules.set(from, to);
  }
  return [...rules].map(([from, to]) => ({ from, to }));
}

export const formatNotationRules = (rules: NotationRule[]) =>
  rules.map(({ from, to }) => `${from} → ${to}`).join("\n");

/**
 * Where a spelling that has to change occurs in `text`. The kept spellings take part in the search
 * as well: the longest match wins, so with `サーバ → サーバー` the text "サーバー" is a kept
 * spelling that is left alone instead of becoming "サーバーー".
 */
export function findVariants(text: string, rules: NotationRule[]) {
  const replacement = new Map(rules.map(({ from, to }) => [from, to]));
  const terms = [...replacement.keys(), ...rules.map(({ to }) => to)];
  return findTerms(text, terms).flatMap(({ start, term }) => {
    const to = replacement.get(term);
    return to === undefined ? [] : [{ start, from: term, to }];
  });
}

/**
 * A textlint rule whose only job is its fix. It runs on text nodes, so code blocks, inline code
 * and front matter are never touched.
 */
export function unifyNotationRule(rules: NotationRule[]) {
  const reporter = (context: RuleContext) => {
    const { Syntax, RuleError, report, fixer, locator, getSource } = context;
    return {
      [Syntax.Str](node: StrNode) {
        // Escapes and entities make the source differ from the text; offsets would not line up.
        if (getSource(node) !== node.value) return;
        for (const { start, from, to } of findVariants(node.value, rules)) {
          const end = start + from.length;
          report(
            node,
            new RuleError(`表記ゆれ: 「${from}」を「${to}」に統一します`, {
              padding: locator.range([start, end]),
              fix: fixer.replaceTextRange([start, end], to),
            }),
          );
        }
      },
    };
  };
  // textlint only applies fixes from rules that name a fixer.
  return { linter: reporter, fixer: reporter };
}
