#!/usr/bin/env node
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { openLibrary } from "@utakatakyosui/zenn-book-core";
import { openGithubLibrary } from "@utakatakyosui/zenn-book-core/github";
import { createStudioHandler, send } from "./handler.ts";
import { readClientFile } from "./static.ts";
import { startZennPreview } from "./zenn.ts";

if (process.argv.includes("--help")) {
  console.log(
    "zenn-book-studio [原稿ディレクトリ]\nzenn-book-studio --repo owner/repo [取得先]\nPORT=4310 ZENN_PORT=4311",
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
const clientDir = fileURLToPath(new URL("../client", import.meta.url));
const handle = createStudioHandler({ library, origin, zennUrl: "http://" + host + ":" + zennPort });
const server = createServer(async (req, res) => {
  if (await handle(req, res)) return;
  const file =
    req.method === "GET"
      ? readClientFile(new URL(req.url ?? "/", origin).pathname, clientDir)
      : null;
  if (file) send(res, file.type, file.data);
  else send(res, "text/plain", "Not found", 404);
});
server.listen(port, host, () => {
  const zenn = startZennPreview(library.root, host, zennPort);
  process.on("exit", () => zenn.kill());
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit());
  zenn.once("exit", (code) => {
    console.error("Zennプレビューが終了しました");
    process.exit(code || 0);
  });
  console.log("CMS " + origin);
});
