import { TextlintKernel, type TextlintKernelRule } from "@textlint/kernel";
import markdown from "@textlint/textlint-plugin-markdown";
import { lint } from "markdownlint/promise";
import { applyFixes } from "markdownlint";
import type { Configuration } from "markdownlint";
import technical from "textlint-rule-preset-ja-technical-writing";
import spacing from "textlint-rule-preset-ja-spacing";
import aiWords from "textlint-rule-preset-ai-words-ja";
import prh from "textlint-rule-prh";
import allowlist from "textlint-filter-rule-allowlist";
import comments from "textlint-filter-rule-comments";
import nodeTypes from "textlint-filter-rule-node-types";
import mdConfig from "../../../../../.markdownlint.json";
import textConfig from "../../../../../.textlintrc.json";
import dictionary from "../../../../../prh.yml?raw";
import type { ManuscriptIssue, ManuscriptLintResult } from "./manuscript-lint";
import { wrapTermsRule, wrapTermsRuleId } from "./wrap-terms";
import { unifyNotationRule, unifyNotationRuleId, type NotationRule } from "./unify-notation";
import type { RepositoryLint } from "../../shared/repository-lint";

type Preset = {
  rules: Record<string, TextlintKernelRule["rule"]>;
  rulesConfig: Record<string, TextlintKernelRule["options"]>;
};

// The rule packages mix module.exports with Babel's exports.default.
function moduleValue<T extends object>(value: T): T {
  return "default" in value ? (value.default as T) : value;
}

function expandPreset(
  name: string,
  preset: Preset,
  overrides: Record<string, unknown>,
): TextlintKernelRule[] {
  preset = moduleValue(preset);
  return Object.entries(preset.rules).map(([id, rule]) => ({
    ruleId: `${name}/${id}`,
    rule,
    options: (overrides[id] ?? preset.rulesConfig[id] ?? true) as TextlintKernelRule["options"],
  }));
}

const lintRules: TextlintKernelRule[] = [
  ...expandPreset(
    "ja-technical-writing",
    technical,
    textConfig.rules["preset-ja-technical-writing"],
  ),
  ...expandPreset("ja-spacing", spacing, textConfig.rules["preset-ja-spacing"]),
  ...expandPreset("ai-words-ja", aiWords, {}),
  // Inline the repository dictionary; browsers must never resolve filesystem rulePaths.
  { ruleId: "prh", rule: moduleValue(prh), options: { ruleContents: [dictionary] } },
];

const options = {
  ext: ".md",
  plugins: [{ pluginId: "markdown", plugin: moduleValue(markdown) }],
  rules: lintRules,
  filterRules: [
    { ruleId: "allowlist", rule: moduleValue(allowlist), options: textConfig.filters.allowlist },
    { ruleId: "comments", rule: moduleValue(comments), options: true },
    {
      ruleId: "node-types",
      rule: moduleValue(nodeTypes),
      options: textConfig.filters["node-types"],
    },
  ],
};

/** Both deployments use this same bundled configuration, rules, and local dictionary. */
export async function checkManuscript(
  source: string,
  enabled: RepositoryLint,
): Promise<ManuscriptLintResult> {
  const [markdownResults, textResults] = await Promise.all([
    enabled.markdownlint
      ? lint({
          strings: { manuscript: source },
          config: mdConfig as Configuration,
        })
      : { manuscript: [] },
    enabled.textlint ? new TextlintKernel().lintText(source, options) : { messages: [] },
  ]);
  const issues: ManuscriptIssue[] = [
    ...markdownResults.manuscript.map((issue) => ({
      engine: "MarkdownLint" as const,
      rule: issue.ruleNames[0],
      message: issue.ruleDescription + (issue.errorDetail ? ` (${issue.errorDetail})` : ""),
      line: issue.lineNumber,
      column: issue.errorRange?.[0] ?? 1,
    })),
    ...textResults.messages.map((issue) => ({
      engine: "Textlint" as const,
      rule: issue.ruleId,
      message: issue.message,
      line: issue.line,
      column: issue.column,
    })),
  ];
  return { issues: issues.sort((a, b) => a.line - b.line || a.column - b.column) };
}

export interface FixSettings {
  /** Terms to put between backticks. */
  terms: string[];
  /** Spellings to replace by the one the writer keeps. Optional: absent means none. */
  notation?: NotationRule[];
  /** Whether to apply the fixes that Lint can make. */
  autofix: boolean;
}

export interface FixedManuscript extends ManuscriptLintResult {
  source: string;
  /** How many terms were put between backticks. */
  wrapped: number;
  /** How many spellings were replaced by the one the writer keeps. */
  unified: number;
  /** How many Lint findings were fixed. */
  fixed: number;
}

/**
 * Applies what can be fixed without asking: the writer's terms go between backticks, and Lint
 * findings with a fix are fixed. Returns the new text and the findings that remain.
 */
export async function fixManuscript(
  source: string,
  enabled: RepositoryLint,
  settings: FixSettings,
): Promise<FixedManuscript> {
  let text = source;
  let wrapped = 0;
  let unified = 0;
  let fixed = 0;
  const notation = settings.notation ?? [];
  const unify = async () => {
    if (notation.length === 0) return;
    const result = await new TextlintKernel().fixText(text, {
      ...options,
      rules: [
        {
          ruleId: unifyNotationRuleId,
          rule: unifyNotationRule(notation) as TextlintKernelRule["rule"],
        },
      ],
    });
    unified += result.applyingMessages.length;
    text = result.output;
  };
  // Its own pass, before the terms are wrapped, so the two never compete for the same text.
  await unify();
  const rules: TextlintKernelRule[] = [
    ...(settings.terms.length > 0
      ? [
          {
            ruleId: wrapTermsRuleId,
            rule: wrapTermsRule(settings.terms) as TextlintKernelRule["rule"],
          },
        ]
      : []),
    ...(settings.autofix && enabled.textlint ? lintRules : []),
  ];
  if (rules.length > 0) {
    const result = await new TextlintKernel().fixText(text, { ...options, rules });
    for (const message of result.applyingMessages) {
      if (message.ruleId === wrapTermsRuleId) wrapped++;
      else fixed++;
    }
    text = result.output;
  }
  if (settings.autofix && enabled.markdownlint) {
    const { manuscript } = await lint({
      strings: { manuscript: text },
      config: mdConfig as Configuration,
    });
    const fixable = manuscript.filter((issue) => issue.fixInfo);
    if (fixable.length > 0) {
      text = applyFixes(text, fixable);
      fixed += fixable.length;
    }
  }
  // The dictionary's own fixes may have undone a spelling the writer chose, so the writer's rules
  // get the last word.
  await unify();
  return { ...(await checkManuscript(text, enabled)), source: text, wrapped, unified, fixed };
}
