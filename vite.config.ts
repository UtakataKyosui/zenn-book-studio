import { defineConfig } from "vite-plus";

export default defineConfig({
  // Third-party skills are kept byte-for-byte as published upstream.
  // `void init` owns the block it injects into AGENTS.md and rewrites it when its bytes differ.
  // `void.lock.json` is written by Void, which also rewrites it.
  fmt: {
    ignorePatterns: [
      ".claude/skills/**",
      ".claude/agents/**",
      ".agents/skills/**",
      "AGENTS.md",
      "apps/studio/void.lock.json",
    ],
  },
  lint: {
    ignorePatterns: [".claude/skills/**", ".claude/agents/**", ".agents/skills/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
  },
});
