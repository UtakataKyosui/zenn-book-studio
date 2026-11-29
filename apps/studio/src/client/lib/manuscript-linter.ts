import { TextlintKernel, type TextlintKernelRule } from "@textlint/kernel";
import markdown from "@textlint/textlint-plugin-markdown";
import { lint } from "markdownlint/promise";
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

const options = {
  ext: ".md",
  plugins: [{ pluginId: "markdown", plugin: moduleValue(markdown) }],
  rules: [
    ...expandPreset(
      "ja-technical-writing",
      technical,
      textConfig.rules["preset-ja-technical-writing"],
    ),
    ...expandPreset("ja-spacing", spacing, textConfig.rules["preset-ja-spacing"]),
    ...expandPreset("ai-words-ja", aiWords, {}),
    // Inline the repository dictionary; browsers must never resolve filesystem rulePaths.
    { ruleId: "prh", rule: moduleValue(prh), options: { ruleContents: [dictionary] } },
  ],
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
