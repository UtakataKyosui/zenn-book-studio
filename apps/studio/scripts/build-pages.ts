import { build } from "vite-plus";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { copyTypstAssets } from "./typst-assets.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, "dist/pages");
const require = createRequire(import.meta.url);
rmSync(output, { recursive: true, force: true });
await build({ root, build: { outDir: output, emptyOutDir: true } });
// Build an entirely bundled worker. No Node server/native Typst code enters Pages.
await build({
  root,
  configFile: false,
  publicDir: false,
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
// Import the actual bundle without a DOM to catch browser-only dependencies before upload.
await import(pathToFileURL(resolve(output, "_worker.js")).href);
const vendor = resolve(dirname(require.resolve("vditor/package.json")), "dist");
mkdirSync(resolve(output, "vendor/vditor"), { recursive: true });
cpSync(vendor, resolve(output, "vendor/vditor/dist"), { recursive: true });
await copyTypstAssets(output);
// All paths go through the worker, including images and future API routes.
writeFileSync(
  resolve(output, "_routes.json"),
  JSON.stringify({ version: 1, include: ["/*"], exclude: [] }),
);
