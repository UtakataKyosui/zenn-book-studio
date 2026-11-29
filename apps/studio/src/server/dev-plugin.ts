import { localWorkspace } from "./workspace.ts";
import { stopZennPreview } from "./zenn.ts";
import type { Plugin } from "vite-plus";

/**
 * Mounts the studio API on the Vite dev server so the React app runs with HMR.
 * STUDIO_ROOT selects the manuscript directory; defaultRoot is used otherwise.
 */
export function studioDevServer(defaultRoot: () => string): Plugin {
  return {
    name: "zenn-book-studio:dev-server",
    // Vitest also starts a Vite server; only the real dev server needs the API and zenn-cli.
    apply: (_config, env) => env.command === "serve" && !process.env.VITEST,
    async configureServer(server) {
      // Imported lazily so loading vite.config.ts does not require the built workspace packages.
      const [{ openLibrary }, { createStudioHandler }, { startZennPreview }] = await Promise.all([
        import("@utakatakyosui/zenn-book-core"),
        import("./handler.ts"),
        import("./zenn.ts"),
      ]);
      const host = "127.0.0.1";
      const port = server.config.server.port ?? 5173;
      const zennPort = Number(process.env.ZENN_PORT || 4311);
      const library = openLibrary(process.env.STUDIO_ROOT || defaultRoot());
      let zenn = startZennPreview(library.root, host, zennPort);
      const workspace = localWorkspace(library, async (next) => {
        await stopZennPreview(zenn);
        zenn = startZennPreview(next.root, host, zennPort);
      });
      const handle = createStudioHandler({
        workspace,
        library,
        origin: "http://" + host + ":" + port,
        zennUrl: "http://" + host + ":" + zennPort,
      });
      server.httpServer?.once("close", () => zenn.kill());
      server.middlewares.use((req, res, next) => {
        handle(req, res).then((handled) => {
          if (!handled) next();
        }, next);
      });
    },
  };
}
