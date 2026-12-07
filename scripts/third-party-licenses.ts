import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Plugin } from "vite-plus";

export const thirdPartyLicensesFile = "THIRD_PARTY_LICENSES.txt";

type Package = { name: string; version: string; license: string; text: string };

const licenseFile = /^(un)?(licen[cs]e|copying|notice)(\.|-|$)/i;
const licenseText = (file: string) =>
  readFileSync(new URL(`./licenses/${file}`, import.meta.url), "utf8").trim();
// Apache-2.0 requires a copy of the license even when a package ships none.
const fullTexts: Record<string, string> = { "Apache-2.0": licenseText("Apache-2.0.txt") };
// Upstream license files for packages whose npm tarball ships none (sources in licenses/README.md).
const upstreamTexts: Record<string, string[]> = {
  boolbase: ["boolbase.txt"],
  prh: ["prh.txt"],
  regx: ["regx.txt"],
  "onnxruntime-common": ["onnxruntime.txt"],
  "onnxruntime-web": ["onnxruntime.txt", "onnxruntime-third-party-notices.txt"],
};
// License files that packages keep below their top directory.
const nestedFiles: Record<string, string[]> = {
  // The analyzer derives from kuromoji.js (Apache-2.0); the bundled dictionary from mecab-ipadic.
  kuromojin: ["src/analyzer/NOTICE.md", "src/analyzer/LICENSE-2.0.txt", "dict/NOTICE.md"],
};
// Packages that web workers bundle, added to the client's notice file.
const workerPackages = new Map<string, Package>();

function packageAt(dir: string): Package | undefined {
  const manifest = join(dir, "package.json");
  if (!existsSync(manifest)) return;
  const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
    name?: string;
    version?: string;
    license?: string | { type?: string };
  };
  const license = typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? "UNKNOWN");
  const name = pkg.name ?? dir;
  const texts = [
    ...readdirSync(dir)
      .filter((file) => licenseFile.test(file))
      .sort(),
    ...(nestedFiles[name] ?? []),
  ].map((file) => {
    const path = join(dir, file);
    if (!existsSync(path)) throw new Error(`${name}@${pkg.version}: ${file} is missing`);
    return readFileSync(path, "utf8").trim();
  });
  return {
    name,
    version: pkg.version ?? "",
    license,
    text:
      texts.join("\n\n") ||
      upstreamTexts[name]?.map(licenseText).join("\n\n") ||
      fullTexts[license] ||
      `(No license file in the package. License: ${license})`,
  };
}

function packageOf(id: string): Package | undefined {
  const path = id.replace(/^\0/, "").replace(/\?.*$/, "").replaceAll("\\", "/");
  const at = path.lastIndexOf("/node_modules/");
  if (at < 0) return;
  const rest = path.slice(at + "/node_modules/".length).split("/");
  const name = rest[0]?.startsWith("@") ? rest.slice(0, 2).join("/") : rest[0];
  if (!name) return;
  return packageAt(path.slice(0, at) + "/node_modules/" + name);
}

function collect(moduleIds: Iterable<string>, into: Map<string, Package>) {
  for (const id of moduleIds) {
    const pkg = packageOf(id);
    if (pkg) into.set(`${pkg.name}@${pkg.version}`, pkg);
  }
}

function render(packages: Map<string, Package>) {
  const sections = [...packages.values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
    .map((pkg) => `${pkg.name}@${pkg.version} (${pkg.license})\n\n${pkg.text}`);
  return (
    "This directory contains code from the following third-party packages.\n\n" +
    sections.join("\n\n" + "-".repeat(80) + "\n\n") +
    "\n"
  );
}

/**
 * Writes the licenses of the packages bundled into this output to THIRD_PARTY_LICENSES.txt.
 * `extraPackages` lists the package.json paths of code that other tools add to the output.
 */
export function thirdPartyLicenses(extraPackages: string[] = []): Plugin {
  return {
    name: "third-party-licenses",
    apply: "build",
    generateBundle(_options, bundle) {
      const packages = new Map<string, Package>();
      for (const output of Object.values(bundle))
        if (output.type === "chunk") collect(output.moduleIds, packages);
      if (this.environment?.name === "client") {
        for (const [key, pkg] of workerPackages) packages.set(key, pkg);
        for (const manifest of extraPackages) {
          const pkg = packageAt(dirname(manifest));
          if (pkg) packages.set(`${pkg.name}@${pkg.version}`, pkg);
        }
      }
      if (packages.size === 0) return;
      this.emitFile({ type: "asset", fileName: thirdPartyLicensesFile, source: render(packages) });
    },
  };
}

/** Collects the packages a web worker bundles for the client's THIRD_PARTY_LICENSES.txt. */
export function workerThirdPartyLicenses(): Plugin {
  return {
    name: "worker-third-party-licenses",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle))
        if (output.type === "chunk") collect(output.moduleIds, workerPackages);
    },
  };
}
