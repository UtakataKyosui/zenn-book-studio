// These packages ship JavaScript only. Keep their public rule/plugin shapes typed here.
declare module "textlint-rule-preset-ja-technical-writing" {
  import type { TextlintKernelRule } from "@textlint/kernel";
  const preset: {
    rules: Record<string, TextlintKernelRule["rule"]>;
    rulesConfig: Record<string, TextlintKernelRule["options"]>;
  };
  export default preset;
}
declare module "textlint-rule-preset-ja-spacing" {
  import type { TextlintKernelRule } from "@textlint/kernel";
  const preset: {
    rules: Record<string, TextlintKernelRule["rule"]>;
    rulesConfig: Record<string, TextlintKernelRule["options"]>;
  };
  export default preset;
}
declare module "textlint-rule-prh" {
  import type { TextlintKernelRule } from "@textlint/kernel";
  const rule: TextlintKernelRule["rule"];
  export default rule;
}
declare module "textlint-filter-rule-allowlist" {
  import type { TextlintKernelFilterRule } from "@textlint/kernel";
  const rule: TextlintKernelFilterRule["rule"];
  export default rule;
}
declare module "textlint-filter-rule-comments" {
  import type { TextlintKernelFilterRule } from "@textlint/kernel";
  const rule: TextlintKernelFilterRule["rule"];
  export default rule;
}
declare module "textlint-filter-rule-node-types" {
  import type { TextlintKernelFilterRule } from "@textlint/kernel";
  const rule: TextlintKernelFilterRule["rule"];
  export default rule;
}
