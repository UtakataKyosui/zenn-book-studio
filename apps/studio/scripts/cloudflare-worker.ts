import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin, registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import type { Plugin } from "vite-plus";
import { copyTypstAssets } from "./typst-assets.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
// Mastra loads these Chat SDK packages on demand. The Worker never uses them.
const optionalModules = new Set(["chat", "chat/ai/tanstack", "@json-render/chat"]);
const optionalImport = /\bimport\(\s*(?:\/\*[\s\S]*?\*\/\s*)+["']([^"']+)["']\s*\)/g;
const unavailable = "\0unavailable:";

const workerEnvironment = "worker";

// Node cannot load `cloudflare:*`, so the import check below gets empty stand-ins for the classes.
const cloudflareStandIns =
  "export class WorkerEntrypoint {}\nexport class DurableObject {}\nexport const env = {};\n";

async function withCloudflareStandIns<T>(run: () => Promise<T>) {
  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) =>
      specifier.startsWith("cloudflare:")
        ? { url: specifier, shortCircuit: true }
        : nextResolve(specifier, context),
    load: (url, context, nextLoad) =>
      url.startsWith("cloudflare:")
        ? { format: "module", source: cloudflareStandIns, shortCircuit: true }
        : nextLoad(url, context),
  });
  try {
    return await run();
  } finally {
    hooks.deregister();
  }
}

const workerEnvironmentOptions = {
  // Workers have Web APIs but no DOM: do not select package "browser" implementations.
  resolve: { mainFields: ["module", "main"] },
  build: {
    minify: true,
    sourcemap: false,
    rolldownOptions: {
      external: isBuiltin,
      output: {
        codeSplitting: false,
        // Some dependencies use CommonJS to load Node built-ins.
        banner:
          'import { createRequire as createBuiltinRequire } from "node:module";\nconst require = createBuiltinRequire(import.meta.url ?? "/worker.js");',
        // `cloudflare:*` modules come from the Workers runtime itself.
        paths: (id: string) => (/^(node|cloudflare):/.test(id) ? id : "node:" + id),
      },
    },
  },
};

/** Replaces dependencies the Worker cannot use with modules that fail when called. */
function workerShims(): Plugin {
  return {
    name: "worker-shims",
    enforce: "pre",
    applyToEnvironment: (environment) => environment.name === workerEnvironment,
    // The magic comments would keep the bundler from resolving these imports at all.
    transform(code) {
      const next = code.replace(optionalImport, (_, id: string) =>
        optionalModules.has(id) ? `import(${JSON.stringify(id)})` : _,
      );
      if (next !== code) return { code: next, map: null };
    },
    resolveId(id) {
      if (id === "xxhash-wasm") return resolve(root, "scripts/xxhash-wasm.ts");
      if (optionalModules.has(id)) return unavailable + id;
    },
    load(id) {
      if (id.startsWith(unavailable))
        return `throw Error(${JSON.stringify(id.slice(unavailable.length) + " is unavailable in the Worker")});`;
    },
  };
}

/** Checks the written Worker bundle before it can be uploaded. */
function workerChecks(): Plugin {
  return {
    name: "worker-checks",
    applyToEnvironment: (environment) => environment.name === workerEnvironment,
    async writeBundle(options, bundle) {
      const bareImports = Object.values(bundle)
        .flatMap((output) =>
          output.type === "chunk"
            ? [
                ...output.code.matchAll(
                  /\bimport\(\s*(?:\/\*[\s\S]*?\*\/\s*)*["'`]([^"'`]+)["'`]\s*\)/g,
                ),
              ]
            : [],
        )
        .map(([, id]) => id)
        .filter((id) => !id.startsWith(".") && !isBuiltin(id));
      if (bareImports.length)
        throw Error("Unbundled imports in the Worker: " + bareImports.join(", "));
      // Import the actual bundle without a DOM to catch browser-only dependencies before upload.
      const entry = Object.values(bundle).find(
        (output) => output.type === "chunk" && output.isEntry,
      );
      if (entry)
        await withCloudflareStandIns(
          () => import(pathToFileURL(resolve(options.dir!, entry.fileName)).href),
        );
    },
  };
}

/** Adds the files the app loads from its own origin to the static assets. */
function workerAssets(): Plugin {
  return {
    name: "worker-assets",
    applyToEnvironment: (environment) => environment.name === "client",
    async writeBundle(options) {
      const assets = options.dir!;
      const vditor = dirname(require.resolve("vditor/package.json"));
      mkdirSync(resolve(assets, "vendor/vditor"), { recursive: true });
      cpSync(resolve(vditor, "dist"), resolve(assets, "vendor/vditor/dist"), { recursive: true });
      cpSync(resolve(vditor, "LICENSE"), resolve(assets, "vendor/vditor/LICENSE"));
      await copyTypstAssets(assets);
    },
  };
}

/** The Markdown parsers' "browser" decoders need a DOM; use the table-based ones. */
function entityDecoders(): Plugin {
  return {
    name: "entity-decoders",
    applyToEnvironment: (environment) => environment.name === workerEnvironment,
    load(id) {
      if (id.endsWith("/parse-entities/decode-entity.browser.js"))
        return readFileSync(id.replace("decode-entity.browser.js", "decode-entity.js"), "utf8");
      if (id.endsWith("/decode-named-character-reference/index.dom.js"))
        return readFileSync(id.replace("index.dom.js", "index.js"), "utf8");
    },
  };
}

/**
 * Plugins for the Cloudflare build (`cf build`), which runs a plain `vp build`. They write the
 * Worker and its assets to .cloudflare/output/v1. `vp build --mode package` builds the npm
 * package's UI instead, and dev and test runs never start workerd.
 */
export function cloudflareWorker(): Plugin[] {
  return [
    ...cloudflare({ viteEnvironment: { name: workerEnvironment } }),
    {
      name: "worker-environment",
      config: () => ({ environments: { [workerEnvironment]: workerEnvironmentOptions } }),
    },
    workerShims(),
    entityDecoders(),
    workerChecks(),
    workerAssets(),
  ].map((plugin) => ({
    ...plugin,
    apply: (_config, { command, mode }) => command === "build" && mode !== "package",
  }));
}
