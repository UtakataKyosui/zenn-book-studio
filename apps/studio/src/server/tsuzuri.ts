import { createSkill } from "@mastra/core/skills";
import { tsuzuriGuide } from "@utakatakyosui/zenn-manuscript/guides";

// Adapted from MaryCache/tsuzuri, revision 39dc9b4226a6b81ac475309f52a4afffedffe521.
// Review principles only; no Python record workflow. See third-party/tsuzuri/LICENSE.
export const tsuzuriSkill = createSkill({
  name: "tsuzuri",
  description: "文の役割・接続・重要度を踏まえて既存原稿をレビューする。",
  instructions: tsuzuriGuide,
});
