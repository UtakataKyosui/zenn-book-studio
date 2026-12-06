import { defineConfig } from "vite-plus";
import { thirdPartyLicenses } from "../../scripts/third-party-licenses.ts";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/github.ts", "src/config.ts", "src/browser.ts", "src/render.ts"],
    platform: "node",
    dts: { generator: "tsgo" },
    plugins: [thirdPartyLicenses()],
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
