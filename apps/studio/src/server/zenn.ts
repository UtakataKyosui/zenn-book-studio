import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

/** Starts the official zenn-cli preview for the manuscript directory. */
export function startZennPreview(root: string, host: string, port: number) {
  const cli = join(dirname(require.resolve("zenn-cli/package.json")), "dist/server/zenn.js");
  return spawn(process.execPath, [cli, "preview", "--port", String(port), "--host", host], {
    cwd: root,
    stdio: "inherit",
  });
}

/** Reuses the preview port while switching only the manuscript working directory. */
export async function stopZennPreview(child: ReturnType<typeof startZennPreview>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.kill();
  });
}
