import { openLibrary } from "@utakatakyosui/zenn-book-core";
import type { Plugin } from "vite-plus";
import { createStudioHandler } from "./handler.ts";
import { startZennPreview } from "./zenn.ts";

/**
 * Mounts the studio API on the Vite dev server so the React app runs with HMR.
 * STUDIO_ROOT selects the manuscript directory; defaultRoot is used otherwise.
 */
export function studioDevServer(defaultRoot: () => string): Plugin {
  return {
    name: "zenn-book-studio:dev-server",
    // Vitest also starts a Vite server; only the real dev server needs the API and zenn-cli.
    apply: (_config, env) => env.command === "serve" && !process.env.VITEST,
    configureServer(server) {
      const host = "127.0.0.1";
      const port = server.config.server.port ?? 5173;
      const zennPort = Number(process.env.ZENN_PORT || 4311);
      const library = openLibrary(process.env.STUDIO_ROOT || defaultRoot());
      const handle = createStudioHandler({
        library,
        origin: "http://" + host + ":" + port,
        zennUrl: "http://" + host + ":" + zennPort,
      });
      const zenn = startZennPreview(library.root, host, zennPort);
      server.httpServer?.once("close", () => zenn.kill());
      server.middlewares.use((req, res, next) => {
        handle(req, res).then((handled) => {
          if (!handled) next();
        }, next);
      });
    },
  };
}
