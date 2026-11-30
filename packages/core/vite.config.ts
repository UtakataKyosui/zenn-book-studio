import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: [
      "src/index.ts",
      "src/github.ts",
      "src/config.ts",
      "src/browser.ts",
      "src/render.ts",
      "src/hosts.ts",
    ],
    platform: "node",
    dts: { generator: "tsgo" },
    exports: true,
  },
  run: {
    tasks: {
      test: {
        command: "vp test",
        dependsOn: [{ task: "build", from: "dependencies" }],
      },
    },
  },
});
