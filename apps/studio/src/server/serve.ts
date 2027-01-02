import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { openGithubLibrary } from "@utakatakyosui/zenn-book-core/github";
import { desktopOptions, stopWithParent } from "./desktop.ts";
import { createStudioHandler } from "./handler.ts";
import { serveClient } from "./static.ts";
import { localWorkspace } from "./workspace.ts";
import { startZennPreview, stopZennPreview } from "./zenn.ts";

/** Serves the editor and the manuscript API for the arguments after the command name. */
export function serve() {
  if (process.argv.includes("--help")) {
    console.log(
      "zenn-book-studio [原稿ディレクトリ]\nzenn-book-studio --repo owner/repo [取得先]\nzenn-book-studio mcp [原稿ディレクトリ]  Claude Code などに登録する MCP サーバー（mcp という名前の原稿ディレクトリは ./mcp と指定）\nPORT=4310 ZENN_PORT=4311",
    );
    process.exit(0);
  }
  const args = process.argv.slice(2);
  if (
    (args[0] === "--repo" && (!args[1] || args.length > 3)) ||
    (args[0] !== "--repo" && (args.length > 1 || args[0]?.startsWith("-")))
  ) {
    console.error("引数が正しくありません。--help を参照してください");
    process.exit(1);
  }
  const library =
    args[0] === "--repo" ? openGithubLibrary(args[1], args[2]) : openLibrary(args[0] || ".");
  const port = Number(process.env.PORT || 4310);
  const zennPort = Number(process.env.ZENN_PORT || 4311);
  const host = "127.0.0.1";
  const origin = "http://" + host + ":" + port;
  // The bin itself, not this module: the bundle splits the editor into its own chunk.
  const cliPath = realpathSync(process.argv[1]);
  const { desktop, fontPaths } = desktopOptions(process.env);
  const clientDir = fileURLToPath(new URL("../client", import.meta.url));
  let zenn: ReturnType<typeof startZennPreview>;
  const workspace = localWorkspace(
    library,
    async (next) => {
      await stopZennPreview(zenn);
      zenn = startZennPreview(next.root, host, zennPort);
    },
    // MCP clients start this same CLI, so the command works wherever Studio is installed.
    // The desktop app's own copy moves when the app is updated, so it offers no command.
    desktop
      ? {}
      : {
          // npx runs Studio from a cache npm may prune; register npx itself so the command keeps working.
          mcpServer: (root) =>
            /[\\/]_npx[\\/]/.test(cliPath)
              ? { command: "npx", args: ["-y", "@utakatakyosui/zenn-book-mcp", root] }
              : { command: process.execPath, args: [cliPath, "mcp", root] },
        },
  );
  const handle = createStudioHandler({
    library,
    workspace,
    origin,
    zennUrl: "http://" + host + ":" + zennPort,
    fontPaths,
  });
  const server = createServer(async (req, res) => {
    if (!(await handle(req, res))) serveClient(req, res, clientDir, origin, !desktop);
  });
  server.listen(port, host, () => {
    zenn = startZennPreview(library.root, host, zennPort);
    process.on("exit", () => zenn.kill());
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit());
    if (desktop) stopWithParent(process.stdin, () => process.exit());
    console.log("CMS " + origin);
  });
}
