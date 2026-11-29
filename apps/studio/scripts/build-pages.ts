import { build } from "vite-plus";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyTypstAssets } from "./typst-assets.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, "dist/pages");
const require = createRequire(import.meta.url);
// Mastra loads these Chat SDK packages on demand. Wrangler re-bundles the worker and stops on bare imports.
const optionalModules = new Set(["chat", "chat/ai/tanstack", "@json-render/chat"]);
const optionalImport = /\bimport\(\s*(?:\/\*[\s\S]*?\*\/\s*)+["']([^"']+)["']\s*\)/g;
const unavailable = "\0unavailable:";
const workerShims = {
  name: "worker-shims",
  enforce: "pre" as const,
  // The magic comments would keep the bundler from resolving these imports at all.
  transform(code: string) {
    const next = code.replace(optionalImport, (_, id: string) =>
      optionalModules.has(id) ? `import(${JSON.stringify(id)})` : _,
    );
    if (next !== code) return next;
  },
  resolveId(id: string) {
    if (id === "xxhash-wasm") return resolve(root, "scripts/xxhash-wasm.ts");
    if (optionalModules.has(id)) return unavailable + id;
  },
  load(id: string) {
    if (id.startsWith(unavailable))
      return `throw Error(${JSON.stringify(id.slice(unavailable.length) + " is unavailable in the Pages worker")});`;
  },
};
rmSync(output, { recursive: true, force: true });
await build({ root, build: { outDir: output, emptyOutDir: true } });
// Build an entirely bundled worker. No Node server/native Typst code enters Pages.
await build({
  root,
  configFile: false,
  publicDir: false,
  plugins: [workerShims],
  // Workers have Web APIs but no DOM: do not select package "browser" implementations.
  resolve: { conditions: ["workerd", "module", "import"], mainFields: ["module", "main"] },
  build: {
    outDir: output,
    emptyOutDir: false,
    target: "es2022",
    minify: true,
    rolldownOptions: {
      external: isBuiltin,
      output: {
        codeSplitting: false,
        // Some dependencies use CommonJS to load Node built-ins.
        banner:
          'import { createRequire as createBuiltinRequire } from "node:module";\nconst require = createBuiltinRequire(import.meta.url ?? "/_worker.js");',
        paths: (id) => (id.startsWith("node:") ? id : "node:" + id),
      },
    },
    lib: {
      entry: resolve(root, "src/cloud/worker.ts"),
      formats: ["es"],
      fileName: () => "_worker.js",
    },
  },
});
const worker = resolve(output, "_worker.js");
const bareImports = [
  ...readFileSync(worker, "utf8").matchAll(
    /\bimport\(\s*(?:\/\*[\s\S]*?\*\/\s*)*["'`]([^"'`]+)["'`]\s*\)/g,
  ),
]
  .map(([, id]) => id)
  .filter((id) => !id.startsWith(".") && !isBuiltin(id));
if (bareImports.length) throw Error("Unbundled imports in _worker.js: " + bareImports.join(", "));
// Import the actual bundle without a DOM to catch browser-only dependencies before upload.
await import(pathToFileURL(worker).href);
const vendor = resolve(dirname(require.resolve("vditor/package.json")), "dist");
mkdirSync(resolve(output, "vendor/vditor"), { recursive: true });
cpSync(vendor, resolve(output, "vendor/vditor/dist"), { recursive: true });
await copyTypstAssets(output);
// All paths go through the worker, including images and future API routes.
writeFileSync(
  resolve(output, "_routes.json"),
  JSON.stringify({ version: 1, include: ["/*"], exclude: [] }),
);
