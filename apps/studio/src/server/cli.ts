#!/usr/bin/env node
// `mcp` serves the manuscripts to an MCP client over stdio; anything else starts the editor.
if (process.argv[2] === "mcp") {
  const { runStdioServer } = await import("@utakatakyosui/zenn-book-mcp");
  await runStdioServer(
    process.argv.slice(3),
    "zenn-book-studio mcp [原稿ディレクトリ]\nClaude Code: claude mcp add zenn-book-studio -- npx -y @utakatakyosui/zenn-book-studio mcp <原稿ディレクトリ>",
  );
} else {
  const { serve } = await import("./serve.ts");
  serve();
}
