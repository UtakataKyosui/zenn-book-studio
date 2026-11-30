#!/usr/bin/env node
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createStudioMcpServer } from "./server.ts";

// stdout carries the MCP protocol, so messages for people go to stderr.
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.error(
    "zenn-book-mcp [原稿ディレクトリ]\nClaude Code: claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-mcp <原稿ディレクトリ>",
  );
  process.exit(0);
}
if (args.length > 1 || args[0]?.startsWith("-")) {
  console.error("引数が正しくありません。--help を参照してください");
  process.exit(1);
}
let library;
try {
  library = openLibrary(args[0] || ".");
} catch {
  console.error("原稿ディレクトリを開けません: " + (args[0] || "."));
  process.exit(1);
}
const server = createStudioMcpServer({ library });
await server.connect(new StdioServerTransport());
