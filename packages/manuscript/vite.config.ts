import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/links.ts"],
    dts: { generator: "tsgo" },
    exports: true,
  },
});
