#!/usr/bin/env node
import { runStdioServer } from "./run.ts";

await runStdioServer(
  process.argv.slice(2),
  "zenn-book-mcp [原稿ディレクトリ]\nClaude Code: claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-mcp <原稿ディレクトリ>",
);
