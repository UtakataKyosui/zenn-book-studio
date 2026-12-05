import { defineConfig } from "vite-plus";

export default defineConfig({
  // Third-party skills are kept byte-for-byte as published upstream.
  fmt: { ignorePatterns: [".claude/skills/**", ".claude/agents/**", ".agents/skills/**"] },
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
