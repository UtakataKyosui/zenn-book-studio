import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, lazyPlugins } from "vite-plus";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { studioDevServer } from "./src/server/dev-plugin.ts";
import { cloudflareWorker } from "./scripts/cloudflare-worker.ts";
import { pwa } from "./src/server/pwa.ts";

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Both Markdown parsers select DOM-based entity decoders for "browser".
// Workers have no document; use the packages' equivalent table-based decoders.
function workerEntityDecoders() {
  return {
    name: "worker-entity-decoders",
    load(id: string) {
      if (id.endsWith("/parse-entities/decode-entity.browser.js"))
        return readFileSync(id.replace("decode-entity.browser.js", "decode-entity.js"), "utf8");
      if (id.endsWith("/decode-named-character-reference/index.dom.js"))
        return readFileSync(id.replace("index.dom.js", "index.js"), "utf8");
    },
  };
}

// Dev edits go to an ignored copy so the fixtures stay clean.
function devManuscripts() {
  const root = dir("./.dev-manuscripts");
  if (!existsSync(root)) cpSync(dir("./fixtures/manuscripts"), root, { recursive: true });
  return root;
}

export default defineConfig({
  resolve: { alias: { "@": dir("./src/client") } },
  plugins: lazyPlugins(() => [
    react(),
    tailwindcss(),
    nodePolyfills({
      include: ["path", "os", "process", "buffer", "assert", "util", "events"],
      globals: { process: true, Buffer: true, global: true },
    }),
    studioDevServer(devManuscripts),
    pwa(),
    ...cloudflareWorker(),
  ]),
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  worker: {
    format: "es",
    plugins: () => [
      workerEntityDecoders(),
      nodePolyfills({
        include: ["path", "os", "process", "buffer", "assert", "util", "events"],
        globals: { process: true, Buffer: true, global: true },
      }),
    ],
  },
  build: { outDir: "dist/client", emptyOutDir: true },
  pack: {
    entry: ["src/server/cli.ts"],
    outDir: "dist/server",
    platform: "node",
    dts: false,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // Studio polyfills process in its modules. Pass opt-in settings through Vitest’s test environment.
    ...(process.env.WRITING_EVAL_LIVE === "1"
      ? {
          env: {
            WRITING_EVAL_LIVE: "1",
            WRITING_EVAL_MODEL: process.env.WRITING_EVAL_MODEL ?? "",
            WRITING_EVAL_LONG: process.env.WRITING_EVAL_LONG ?? "",
            WRITING_EVAL_API_KEY: process.env.WRITING_EVAL_API_KEY ?? "",
          },
        }
      : {}),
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
        command: "vp build --mode package && vp pack",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
      },
      "build:worker": {
        command: "cf build",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      test: {
        command: "vp test",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
      },
      "test:writing-eval": {
        command: "vp test run --reporter=verbose --silent=false tests/server/writing-live.test.ts",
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
