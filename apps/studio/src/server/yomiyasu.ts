import { createSkill } from "@mastra/core/skills";
import { yomiyasuGuide } from "@utakatakyosui/zenn-manuscript/guides";

// Adapted from yomiyasu 2.5.0 (MIT, nanaism); see third-party/yomiyasu/LICENSE.
// Only editorial principles are used: no filesystem/Python workflow is exposed to the model.
export const yomiyasuSkill = createSkill({
  name: "yomiyasu",
  description: "意味と条件を保ちながら AI 特有の不自然な日本語を校正する。",
  instructions: yomiyasuGuide,
});
