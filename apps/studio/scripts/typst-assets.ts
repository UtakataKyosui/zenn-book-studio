import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
export const typstAssetPath = "vendor/typst/v0.7.0-noto2.003";
const fontBase =
  "https://raw.githubusercontent.com/notofonts/noto-cjk/9b0f1436e455d902de067a2501422e5dc71ad16b/Serif/";
const fonts = [
  {
    name: "NotoSerifJP-Regular.otf",
    path: "SubsetOTF/JP/NotoSerifJP-Regular.otf",
    sha: "2c9a12dbd4f2408c4610c7ee84a108b62d7236c3775baed618c64d9cb44b2f04",
  },
  {
    name: "NotoSerifJP-Bold.otf",
    path: "SubsetOTF/JP/NotoSerifJP-Bold.otf",
    sha: "1e03488a0d5e819f07fcd74f54703a7961ba466d3ae900f8a2a730541e6d4543",
  },
  {
    name: "LICENSE",
    path: "LICENSE",
    sha: "6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2",
  },
];

/** Downloads the pinned fonts (or reuses the hash-checked cache) and returns their paths. */
export async function fetchTypstFonts() {
  const cache = resolve(root, "node_modules/.cache/studio-fonts");
  await mkdir(cache, { recursive: true });
  return Promise.all(
    fonts.map(async (font) => {
      const path = resolve(cache, font.name);
      const cached = await readFile(path).catch(() => null);
      if (!cached || createHash("sha256").update(cached).digest("hex") !== font.sha) {
        const response = await fetch(fontBase + font.path, { signal: AbortSignal.timeout(60_000) });
        if (!response.ok) throw Error("日本語フォントの取得に失敗しました: " + font.name);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (createHash("sha256").update(bytes).digest("hex") !== font.sha)
          throw Error("フォントのハッシュが一致しません: " + font.name);
        await writeFile(path, bytes);
      }
      return { name: font.name, path };
    }),
  );
}

export async function copyTypstAssets(output: string) {
  const target = resolve(output, typstAssetPath);
  await mkdir(target, { recursive: true });
  const files = await fetchTypstFonts();
  await Promise.all(files.map((file) => copyFile(file.path, resolve(target, file.name))));
  const wasm = await readFile(require.resolve("@myriaddreamin/typst-ts-web-compiler/wasm"));
  // Workers limit each static asset to 25 MiB. Reassemble two smaller files in the browser.
  const middle = Math.ceil(wasm.length / 2);
  await Promise.all([
    writeFile(resolve(target, "compiler.0.bin"), wasm.subarray(0, middle)),
    writeFile(resolve(target, "compiler.1.bin"), wasm.subarray(middle)),
  ]);
}
