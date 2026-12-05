import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/guides.ts", "src/links.ts", "src/links-node.ts"],
    dts: { generator: "tsgo" },
    exports: true,
  },
});
