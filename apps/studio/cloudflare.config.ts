import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "zenn-book-studio",
    compatibilityDate: "2026-11-29",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/cloud/worker.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: true,
    },
    exports: { GithubTokenRefresh: exports.durableObject({ storage: "sqlite" }) },
    env: {
      GITHUB_TOKEN_REFRESH: bindings.durableObject({
        worker: "zenn-book-studio",
        exportName: "GithubTokenRefresh",
      }),
      ASSETS: bindings.assets(),
      APP_ORIGIN: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GITHUB_APP_SLUG: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      CLOUDFLARE_CLIENT_ID: bindings.secret(),
      CLOUDFLARE_CLIENT_SECRET: bindings.secret(),
    },
  },
});
