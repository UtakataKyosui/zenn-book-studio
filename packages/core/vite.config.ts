import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/github.ts"],
    platform: "node",
    dts: { generator: "tsgo" },
    exports: true,
  },
  test: {
    // minitype shares ./font-caches.db across processes; creating it concurrently fails with "database is locked".
    fileParallelism: false,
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
