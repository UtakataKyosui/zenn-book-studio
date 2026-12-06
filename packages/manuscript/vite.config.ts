import { defineConfig } from "vite-plus";
import { thirdPartyLicenses } from "../../scripts/third-party-licenses.ts";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/guides.ts", "src/links.ts", "src/links-node.ts"],
    dts: { generator: "tsgo" },
    plugins: [thirdPartyLicenses()],
    exports: true,
  },
});
