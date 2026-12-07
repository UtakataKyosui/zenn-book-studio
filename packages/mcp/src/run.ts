import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { researchLinks } from "@utakatakyosui/zenn-manuscript/links-node";
import { createLocalSource } from "./local.ts";
import { createStudioMcpServer } from "./server.ts";

/**
 * Serves the manuscripts in `args[0]` (default: the current directory) over stdio.
 * stdout carries the MCP protocol, so messages for people go to stderr.
 */
export async function runStdioServer(args: string[], usage: string) {
  if (args.includes("--help")) {
    console.error(usage);
    return;
  }
  if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error("引数が正しくありません。--help を参照してください");
    process.exitCode = 1;
    return;
  }
  let library;
  try {
    library = openLibrary(args[0] || ".");
  } catch {
    console.error("原稿ディレクトリを開けません: " + (args[0] || "."));
    process.exitCode = 1;
    return;
  }
  await createStudioMcpServer({
    source: createLocalSource(library),
    fetchLinks: researchLinks,
  }).connect(new StdioServerTransport());
}
