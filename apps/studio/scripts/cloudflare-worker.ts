import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin, registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { voidReact } from "@void/react/plugin";
import { voidPlugin } from "void";
import type { Plugin } from "vite-plus";
import { copyTypstAssets } from "./typst-assets.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
// Mastra loads these Chat SDK packages on demand. The Worker never uses them.
const optionalModules = new Set(["chat", "chat/ai/tanstack", "@json-render/chat"]);
// Each comment stops at its first closing delimiter, as it does in JavaScript.
const dynamicImport =
  /\bimport\(\s*((?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*)*)(["'\x60])([^"'\x60]+)\2\s*\)/g;
const unavailable = "\0unavailable:";

const workerEnvironment = "ssr";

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
      const next = code.replace(
        dynamicImport,
        (original, comments: string, quote: string, id: string) =>
          comments && quote !== "\x60" && optionalModules.has(id)
            ? `import(${JSON.stringify(id)})`
            : original,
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
          output.type === "chunk" ? [...output.code.matchAll(dynamicImport)] : [],
        )
        .map(([, , , id]) => id)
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

type ApplyEnv = { command: string; mode: string };

const isWorkerBuild = ({ command, mode }: ApplyEnv) => command === "build" && mode !== "package";

/** Narrows a plugin to some runs, keeping its own `apply` (such as the React plugin's "serve"). */
function restrict(plugin: Plugin, when: (env: ApplyEnv) => boolean): Plugin {
  const own = plugin.apply;
  return {
    ...plugin,
    apply: (config, env) =>
      when(env) &&
      (own === undefined || (typeof own === "function" ? own(config, env) : own === env.command)),
  };
}

/**
 * For the React plugin: every run except the Cloudflare build, where `voidReact()` brings its own
 * copy along with the Pages renderer.
 */
export const outsideWorkerBuild = (plugins: Plugin[]) =>
  plugins.map((plugin) => restrict(plugin, (env) => !isWorkerBuild(env)));

/**
 * Plugins for the Cloudflare build (`cf build`), which runs a plain `vp build`. They write the
 * Worker and its assets to .cloudflare/output/v1. `vp build --mode package` builds the npm
 * package's UI instead, and dev and test runs never start workerd, so `pages/` exists only in the
 * Worker.
 */
export function cloudflareWorker(): Plugin[] {
  return [
    ...voidPlugin(),
    ...(voidReact() as Plugin[]),
    {
      name: "worker-environment",
      config: () => ({
        environments: {
          [workerEnvironment]: workerEnvironmentOptions,
          // The islands plugin sets the client build's input, which would drop the app's index.html.
          client: { build: { rolldownOptions: { input: { index: resolve(root, "index.html") } } } },
        },
      }),
    },
    workerShims(),
    entityDecoders(),
    workerChecks(),
    workerAssets(),
  ].map((plugin) => restrict(plugin, isWorkerBuild));
}
