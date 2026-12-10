import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig, lazyPlugins } from "vite-plus";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { studioDevServer } from "./src/server/dev-plugin.ts";
import { cloudflareWorker, outsideWorkerBuild } from "./scripts/cloudflare-worker.ts";
import { pwa } from "./src/server/pwa.ts";
import {
  thirdPartyLicenses,
  workerThirdPartyLicenses,
} from "../../scripts/third-party-licenses.ts";

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// vite-plugin-pwa bundles these into workbox-*.js outside the client build's module graph.
const workboxRequire = createRequire(createRequire(import.meta.url).resolve("vite-plugin-pwa"));
const workbox = createRequire(workboxRequire.resolve("workbox-build"));
const workboxPackages = ["core", "expiration", "precaching", "routing", "strategies"].map((name) =>
  workbox.resolve(`workbox-${name}/package.json`),
);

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

// The online version's Content-Security-Policy forbids eval, and typst.ts reaches it twice:
// a dynamic importer used only by the Node.js font cache, and the wasm-bindgen glue, which builds
// the compiler's file-access callbacks with `new Function`. Those callbacks are a fixed set of
// one-line bodies, so they are written out instead of evaluated.
const typstCallbacksSource = `
const typstCallbacks = {
  "return this": () => globalThis,
  "return 0": () => 0,
  "return true": () => true,
  "return path": (path) => path,
};
function typstFunction(...parts) {
  const body = parts.at(-1);
  if (Object.hasOwn(typstCallbacks, body)) return typstCallbacks[body];
  const failure = /^throw new Error\\('(.*)'\\)$/.exec(body);
  if (failure) return () => { throw new Error(failure[1]); };
  return new Function(...parts);
}
`;

function typstWithoutEval() {
  // A typst.ts upgrade that moves these calls must fail the build, not the production PDF.
  const replace = (code: string, from: string, to: string) => {
    if (!code.includes(from)) throw Error("typst-without-eval: pattern not found: " + from);
    return code.replaceAll(from, to);
  };
  return {
    name: "typst-without-eval",
    transform(code: string, id: string) {
      if (id.endsWith("/@myriaddreamin/typst.ts/dist/esm/init.mjs"))
        return replace(
          code,
          "new Function('m', 'return import(m)')",
          "(() => Promise.reject(Error('node-fetch-cache is only available in Node.js')))",
        );
      if (id.endsWith("/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs"))
        return (
          replace(code, "new Function(getStringFromWasm0(", "typstFunction(getStringFromWasm0(") +
          typstCallbacksSource
        );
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
    ...outsideWorkerBuild(react()),
    tailwindcss(),
    nodePolyfills({
      include: ["path", "os", "process", "buffer", "assert", "util", "events"],
      globals: { process: true, Buffer: true, global: true },
    }),
    studioDevServer(devManuscripts),
    pwa(),
    ...cloudflareWorker(),
    thirdPartyLicenses(workboxPackages),
  ]),
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  worker: {
    format: "es",
    plugins: () => [
      workerEntityDecoders(),
      typstWithoutEval(),
      nodePolyfills({
        include: ["path", "os", "process", "buffer", "assert", "util", "events"],
        globals: { process: true, Buffer: true, global: true },
      }),
      workerThirdPartyLicenses(),
    ],
  },
  build: { outDir: "dist/client", emptyOutDir: true },
  pack: {
    entry: ["src/server/cli.ts"],
    outDir: "dist/server",
    platform: "node",
    dts: false,
    plugins: [thirdPartyLicenses()],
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
        command: "vp build",
        dependsOn: [{ task: "build", from: ["dependencies", "devDependencies"] }],
        cache: false,
      },
      // Uncached tasks receive every environment variable; a cached one would drop CLOUDFLARE_WORKERS_SUBDOMAIN.
      "deploy:cloudflare": {
        command: "void deploy --platform cloudflare",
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
