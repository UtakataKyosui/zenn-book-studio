import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, lazyPlugins } from "vite-plus";
import { studioDevServer } from "./src/server/dev-plugin.ts";
import { pwa } from "./src/server/pwa.ts";

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Dev edits go to an ignored copy so the fixtures stay clean.
function devManuscripts() {
  const root = dir("./.dev-manuscripts");
  if (!existsSync(root)) cpSync(dir("./fixtures/manuscripts"), root, { recursive: true });
  return root;
}

export default defineConfig({
  resolve: { alias: { "@": dir("./src/client") } },
  plugins: lazyPlugins(() => [react(), tailwindcss(), studioDevServer(devManuscripts), pwa()]),
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  worker: { format: "es" },
  build: { outDir: "dist/client", emptyOutDir: true },
  pack: {
    entry: ["src/server/cli.ts"],
    outDir: "dist/server",
    platform: "node",
    dts: false,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    reporters: ["default", "./tests/server/evals/reporter.ts"],
    setupFiles: ["@mastra/evals/vitest/setup"],
  },
  lint: {
    plugins: ["react", "typescript", "oxc"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "react/rules-of-hooks": "error",
      "react/only-export-components": ["warn", { allowConstantExport: true }],
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      build: {
        command: "vp build && vp pack",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
      },
      "build:pages": {
        command: "node scripts/build-pages.ts",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      test: {
        command: "vp test",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
      },
      // Live evals call the provider, so they run only on request and are never cached.
      "test:evals": {
        command: "vp test tests/server/evals",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      dev: {
        command: "vp dev",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      // Orval formats its output with `vp fmt`, which loads this config and needs built dependencies.
      "generate:api": {
        command: "orval",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      "check:api": {
        command: "orval && git diff --exit-code -- src/shared/api.zod.ts",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      "test:e2e": {
        command: "playwright test",
        dependsOn: ["build"],
        cache: false,
      },
    },
  },
});
