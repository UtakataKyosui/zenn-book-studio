import { defineConfig } from "orval";

export default defineConfig({
  studio: {
    input: { target: "./openapi.yaml" },
    output: {
      client: "zod",
      mode: "single",
      target: "./src/shared/api.zod.ts",
      override: {
        zod: {
          version: 4,
          coerce: { query: ["number"] },
        },
      },
    },
    hooks: { afterAllFilesWrite: "vp fmt" },
  },
});
